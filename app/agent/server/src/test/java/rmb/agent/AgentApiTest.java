package rmb.agent;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Set;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import rmb.app.common.audit.RestAuditFilter;
import rmb.app.core.token.AgentTokenService;
import rmb.domain.Money;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.integration.ExpenseApplicationService;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.organization.EmployeeService;

/**
 * 助手通道的独立进程 API（agent-driven 独立入口）。
 *
 * 本进程只挂 /api/agent/**：身份来自 Bearer 令牌（由页面通道签发、两进程共享同一张表），
 * 授权 = 令牌能力 ∩ 账号 RBAC，数据范围只到令牌代表的员工本人。
 */
@SpringBootTest(classes = AgentApplication.class, properties = {
        "db.url=jdbc:hsqldb:mem=rmb-agent-api;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.channel=agent",
        "app.audit.file=target/agent-audit-test.jsonl",
        // 测试进程自己播种：开发联调里由页面通道播种，这里显式打开以免依赖另一个进程
        "app.dev.seed=true"
})
@Transactional
class AgentApiTest {

    private static final String COST_CENTER = "CC-RD-PLATFORM";
    private static final String BEARER = "Authorization";

    @Autowired
    private WebApplicationContext webContext;

    @Autowired
    private AgentTokenService tokenService;

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private EmployeeDAO employeeDAO;

    @Autowired
    private EmployeeService employeeService;

    @Autowired
    private AccessCatalogService catalogService;

    @Autowired
    private ExpenseApplicationService applicationService;

    @Autowired
    private RestAuditFilter auditFilter;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        // 手工构建的 MockMvc 不会自动挂 Filter bean；审计断言需要显式加进来
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).addFilters(auditFilter).build();
    }

    // 主流程：持只读令牌读到「我是谁」与本人备用金事实；金额是十进制字符串、状态是事实码（D7 输出纪律）。
    @Test
    void readsOwnFactsWithReadToken() throws Exception {
        AgentTokenService.Issued issued = tokenService.issue("E1001", Set.of("read"),
                "agent-sess-facts", Duration.ofMinutes(15));
        long applicationId = draftFor("E1001", "下周去北京出差，预借备用金", "3500");

        mockMvc.perform(get("/api/agent/me").header(BEARER, "Bearer " + issued.rawToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accountId").value("E1001"))
                .andExpect(jsonPath("$.employeeId").value("E1001"))
                .andExpect(jsonPath("$.agentSessionId").value("agent-sess-facts"))
                .andExpect(jsonPath("$.scopes[0]").value("read"))
                // 两个确认开关都关：确认只能在员工页面完成
                .andExpect(jsonPath("$.confirmation").value("page"));

        mockMvc.perform(get("/api/agent/applications/" + applicationId)
                        .header(BEARER, "Bearer " + issued.rawToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.id").value(applicationId))
                .andExpect(jsonPath("$.application.status").value("draft"))
                .andExpect(jsonPath("$.application.amount").value("3500"))
                .andExpect(jsonPath("$.application.currency").value("CNY"))
                .andExpect(jsonPath("$.application.costCenter").value(COST_CENTER))
                .andExpect(jsonPath("$.asOf").isNotEmpty());

        mockMvc.perform(get("/api/agent/applications").header(BEARER, "Bearer " + issued.rawToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(applicationId))
                .andExpect(jsonPath("$.hasMore").value(false))
                .andExpect(jsonPath("$.asOf").isNotEmpty());

        mockMvc.perform(get("/api/agent/applications/options")
                        .header(BEARER, "Bearer " + issued.rawToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.employeeId").value("E1001"))
                .andExpect(jsonPath("$.costCenters[0].code").value(COST_CENTER))
                .andExpect(jsonPath("$.singleLimit").value("10000.00"));
    }

    // 令牌生命周期：缺失、无效、过期、已撤销四种情况都在入口拒绝，且不透露业务事实。
    @Test
    void rejectsMissingInvalidExpiredAndRevokedTokens() throws Exception {
        // 1. 无令牌
        mockMvc.perform(get("/api/agent/me"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("AGENT_TOKEN_REQUIRED"));

        // 2. 伪造令牌
        mockMvc.perform(get("/api/agent/me").header(BEARER, "Bearer agt_not-a-real-token"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("AGENT_TOKEN_INVALID"));

        // 3. 过期令牌：签发 1ms 后失效，不依赖客户端时钟
        AgentTokenService.Issued expired = tokenService.issue("E1001", Set.of("read"),
                "agent-sess-expired", Duration.ofMillis(1));
        Thread.sleep(20);
        mockMvc.perform(get("/api/agent/me").header(BEARER, "Bearer " + expired.rawToken()))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("AGENT_TOKEN_INVALID"));

        // 4. 已撤销令牌：撤销由签发方（页面通道）执行，两个进程经同一张表看到同一结论
        AgentTokenService.Issued revoked = tokenService.issue("E1001", Set.of("read"),
                "agent-sess-revoked", Duration.ofMinutes(15));
        assertTrue(tokenService.revoke("E1001", revoked.token().tokenId()));
        mockMvc.perform(get("/api/agent/me").header(BEARER, "Bearer " + revoked.rawToken()))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("AGENT_TOKEN_INVALID"));
    }

    // 授权口径：令牌能力与账号权限取交集；他人单据按不存在处理，不暴露存在性。
    @Test
    void intersectsTokenScopeWithAccountPermissionAndHidesOthersApplications() throws Exception {
        long ownApplicationId = draftFor("E1001", "出差调研", "1000");

        // 1. 审批人账号没有 applyAdvance：令牌有效，但端点权限拒绝
        String approverToken = tokenService.issue("E1002", Set.of("read"), "agent-sess-approver",
                Duration.ofMinutes(15)).rawToken();
        mockMvc.perform(get("/api/agent/applications/" + ownApplicationId)
                        .header(BEARER, "Bearer " + approverToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        // 2. 令牌缺少 read 能力：即使账号有权限也拒绝
        String scopeToken = tokenService.issue("E1001", Set.of("propose"), "agent-sess-scope",
                Duration.ofMinutes(15)).rawToken();
        mockMvc.perform(get("/api/agent/me").header(BEARER, "Bearer " + scopeToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("AGENT_SCOPE_REQUIRED"));

        // 3. 另一位申请人：令牌与权限都成立，但不是本人单据 → 按不存在处理
        newClaimant("E2001", "王五");
        String otherToken = tokenService.issue("E2001", Set.of("read"), "agent-sess-other",
                Duration.ofMinutes(15)).rawToken();
        mockMvc.perform(get("/api/agent/applications/" + ownApplicationId)
                        .header(BEARER, "Bearer " + otherToken))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("APPLICATION_NOT_FOUND"));
    }

    // 审计：助手调用可归因到通道、会话与令牌，但不得记录令牌明文。
    @Test
    void auditsAttributionWithoutTokenPlaintext() throws Exception {
        AgentTokenService.Issued issued = tokenService.issue("E1001", Set.of("read"),
                "agent-sess-audit", Duration.ofMinutes(15));
        mockMvc.perform(get("/api/agent/me").header(BEARER, "Bearer " + issued.rawToken()))
                .andExpect(status().isOk());

        Path auditFile = Path.of("target/agent-audit-test.jsonl");
        List<String> lines = Files.readAllLines(auditFile, StandardCharsets.UTF_8);
        String agentLine = null;
        for (String line : lines) {
            if (line.contains("\"path\":\"/api/agent/me\"")
                    && line.contains("\"agentSessionId\":\"agent-sess-audit\"")) {
                agentLine = line;
            }
        }
        assertNotNull(agentLine, "应有一条 /api/agent/me 的审计记录");
        assertTrue(agentLine.contains("\"channel\":\"agent\""), "助手进程的审计通道应为 agent");
        assertTrue(agentLine.contains("\"agentTokenId\":\"" + issued.token().tokenId() + "\""),
                "审计应记令牌 id");
        assertFalse(agentLine.contains(issued.rawToken()), "审计不得记录令牌明文");
        assertTrue(lines.stream().noneMatch(line -> line.contains(issued.rawToken())),
                "任何审计行都不得出现令牌明文");
    }

    // 正式口径（D7）：开发确认开关默认关闭，落锤动作一律拒绝，确认只能由员工在页面完成。
    // 即使令牌带了 confirm 能力，只要开关没开也不放行——确认边界不随令牌签发而移动。
    @Test
    void rejectsCommitWhenDevConfirmationIsClosed() throws Exception {
        long applicationId = draftFor("E1001", "下周去北京出差", "3500");
        String proposer = tokenService.issue("E1001", Set.of("read", "propose", "confirm"),
                "agent-sess-commit", Duration.ofMinutes(15)).rawToken();

        mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + proposer))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("CONFIRM_CHANNEL_REQUIRED"));

        // 拒绝后既有事实不变：仍是草稿
        mockMvc.perform(get("/api/agent/applications/" + applicationId)
                        .header(BEARER, "Bearer " + proposer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("draft"));
    }

    /** 用领域服务建一张草稿：本进程没有页面端点，直接走与页面控制器相同的领域入口。 */
    private long draftFor(String employeeId, String purpose, String amount) {
        Employee employee = employeeDAO.findByEmployeeId(employeeId);
        assertNotNull(employee, "开发种子应已创建员工 " + employeeId);
        Money money = new Money();
        money.setAmount(new BigDecimal(amount));
        money.setCurrency("CNY");
        ExpenseApplication application = applicationService.createAdvanceApplication(
                employee, employee, purpose, COST_CENTER, money);
        return application.getId();
    }

    // 员工建档（自动开通同工号账号并绑定流程身份）+ 报销经办角色 + 已完成首改
    private Account newClaimant(String employeeId, String name) {
        employeeService.createEmployee(employeeId, name, "6222-" + employeeId, name);
        Account account = accountDAO.findByAccountId(employeeId);
        assertNotNull(account);
        account.resetToTemporaryPassword("TempPass#123");
        account.changeOwnPassword("TempPass#123", "FinalPass#123");
        catalogService.bootstrapExpenseClaimant(employeeId);
        return account;
    }
}
