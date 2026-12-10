package rmb.agent;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.Date;
import java.util.List;
import java.util.Set;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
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
import rmb.domain.external.BudgetFixtureDAO;
import rmb.domain.external.CostCenterFixtureDAO;
import rmb.domain.external.EmployeeCostCenterAssignmentFixtureDAO;
import rmb.domain.external.QuotaRuleFixtureDAO;
import rmb.domain.fundexecution.BankStatementDAO;
import rmb.domain.fundexecution.BankStatementImportService;
import rmb.domain.fundexecution.BankStatementRow;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.fundexecution.FundSourceRef;
import rmb.domain.organization.DutyAssignmentDAO;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.EmployeeService;

/**
 * 助手通道的写侧与任务驱动入口（agent-driven）。
 *
 * 本类打开开发直连确认（rmb.agent.dev-direct-confirm=true），用「带 confirm 能力的令牌」
 * 走完一条真实链路：员工建草稿并提交 → 审批人批准 → 出纳声明已办理。
 * 正式环境的确认边界由 AgentApiTest 里的默认配置守护：关闭开关时同一动作必须被拒绝。
 */
@SpringBootTest(classes = AgentApplication.class, properties = {
        "db.url=jdbc:hsqldb:mem=rmb-agent-write;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.channel=agent",
        "app.audit.file=target/agent-audit-write.jsonl",
        "app.dev.seed=false",
        // 开发测试例外：允许助手自己完成确认（D7）
        "rmb.agent.dev-direct-confirm=true"
})
@Transactional
class AgentWriteApiTest {

    private static final String BEARER = "Authorization";
    private static final String READ = "read";
    private static final String PROPOSE = "propose";
    private static final String CONFIRM = "confirm";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";
    private static final String COST_CENTER = "CC-AGT-1";

    @Autowired
    private WebApplicationContext webContext;

    @Autowired
    private AgentTokenService tokenService;

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private EmployeeService employeeService;

    @Autowired
    private AccessCatalogService catalogService;

    @Autowired
    private DutyAssignmentDAO dutyDAO;

    @Autowired
    private CostCenterFixtureDAO costCenterDAO;

    @Autowired
    private EmployeeCostCenterAssignmentFixtureDAO costCenterAssignmentDAO;

    @Autowired
    private QuotaRuleFixtureDAO quotaDAO;

    @Autowired
    private BudgetFixtureDAO budgetDAO;

    @Autowired
    private FundArrangementDAO arrangementDAO;

    @Autowired
    private BankStatementImportService importService;

    @Autowired
    private BankStatementDAO statementDAO;

    @Autowired
    private RestAuditFilter auditFilter;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).addFilters(auditFilter).build();
    }

    // 主流程（D7 开发例外）：员工建草稿 → 提交 → 审批人批准 → 出纳声明已办理，每步都由任务驱动给出下一步。
    @Test
    void runsAdvanceChainThroughAgentWithDevConfirmation() throws Exception {
        // 1. 准备：申请人、审批人、出纳，额度与预算桩，职责已指定
        newEmployee("A1001", "张三", "bootstrapClaimant");
        newEmployee("A2001", "李四", "bootstrapApprover");
        newEmployee("A3001", "王五", "bootstrapCashier");
        seedFixtures("A1001");
        dutyDAO.assign(DutyCode.financeApproval, "A2001");
        dutyDAO.assign(DutyCode.cashier, "A2001");
        dutyDAO.assign(DutyCode.cashier, "A3001");
        String claimant = token("A1001");
        String approver = token("A2001");
        String cashier = token("A3001");

        // 2. 建草稿 → 草稿状态，服务端给出 update / submit / abandon 三个候选
        String created = mockMvc.perform(post("/api/agent/applications")
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"下周去北京出差\",\"costCenter\":\"" + COST_CENTER
                                + "\",\"amount\":3500}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("draft"))
                .andExpect(jsonPath("$.application.amount").value("3500"))
                .andExpect(jsonPath("$.application.actions.actions[0].action").value("update"))
                .andExpect(jsonPath("$.application.actions.actions[1].action").value("submit"))
                .andExpect(jsonPath("$.application.actions.actions[1].requiresConfirmation").value(true))
                .andReturn().getResponse().getContentAsString();
        long applicationId = JsonPathValue.id(created);

        // 3. 提交 → 进入待审批，本次动作从候选里消失（状态机说了算，不由助手推断）
        mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("pending"))
                .andExpect(jsonPath("$.application.actions.actions").isEmpty())
                .andExpect(jsonPath("$.application.actions.blockedReason").value("等待审批结果，不能修改或撤回"));

        // 4. 审批人的任务清单里出现这件事；清单只有任务壳，办理对象与可办动作在详情里
        String approvalWork = mockMvc.perform(get("/api/agent/work")
                        .header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].taskId").isNumber())
                .andExpect(jsonPath("$.items[0].taskType").value("advanceApproval"))
                .andExpect(jsonPath("$.items[0].sourceKind").value("process"))
                .andExpect(jsonPath("$.items[0].status").value("processing"))
                .andReturn().getResponse().getContentAsString();
        long approvalTaskId = JsonPathValue.taskId(approvalWork, "advanceApproval");
        String approvalDetail = mockMvc.perform(get("/api/agent/work/" + approvalTaskId)
                        .header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.task.taskId").value(approvalTaskId))
                .andExpect(jsonPath("$.objectType").value("advanceApproval"))
                .andExpect(jsonPath("$.detail.actions.actions[0].action").value("approve"))
                .andReturn().getResponse().getContentAsString();
        long approvalId = JsonPathValue.objectId(approvalDetail);

        mockMvc.perform(post("/api/agent/approvals/" + approvalId + "/approve")
                        .header(BEARER, "Bearer " + approver)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"同意\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.approval.outcome").value("APPROVED"));

        // 5. 申请已生效待放款；出纳的任务清单里出现付款安排，详情给出「声明已办理」
        mockMvc.perform(get("/api/agent/applications/" + applicationId)
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("awaitingFund"))
                .andExpect(jsonPath("$.application.actions.blockedReason").value("已生效，等待出纳办理放款"));

        String cashierWork = mockMvc.perform(get("/api/agent/work")
                        .header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].taskId").isNumber())
                .andExpect(jsonPath("$.items[0].taskType").value("arrangementPending"))
                .andExpect(jsonPath("$.items[0].sourceKind").value("case"))
                .andReturn().getResponse().getContentAsString();
        long cashierTaskId = JsonPathValue.taskId(cashierWork, "arrangementPending");
        String cashierDetail = mockMvc.perform(get("/api/agent/work/" + cashierTaskId)
                        .header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("fundArrangement"))
                .andExpect(jsonPath("$.detail.actions.actions[0].action").value("declare"))
                .andReturn().getResponse().getContentAsString();
        long arrangementId = JsonPathValue.objectId(cashierDetail);

        // 6. 声明已办理 → 待匹配，可办动作变成自动/人工匹配（都还要确认）
        mockMvc.perform(post("/api/agent/arrangements/" + arrangementId + "/declare")
                        .header(BEARER, "Bearer " + cashier))
                                .andExpect(status().isOk())
                .andExpect(jsonPath("$.arrangement.status").value("declared"))
                .andExpect(jsonPath("$.arrangement.actions.actions[0].action").value("matchAuto"))
                .andExpect(jsonPath("$.arrangement.actions.actions[1].action").value("matchManual"));

        // 7. 未经确认不能解除匹配之类的事——这里只验证待匹配状态没有可解除的匹配组
        mockMvc.perform(get("/api/agent/matches/active").header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());
    }


    // 资金执行侧（UC-13-02 主流程）：候选流水 → 自动匹配 → 放款登记成立；匹配组可解除并恢复待匹配。
    // 这条链跨了三个角色，是「同一份 API 面向所有角色」的证据。
    @Test
    void matchesStatementAndRegistersDisbursement() throws Exception {
        // 1. 准备：三个角色、额度与预算、职责指定
        newEmployee("A1001", "张三", "bootstrapClaimant");
        newEmployee("A2001", "李四", "bootstrapApprover");
        newEmployee("A3001", "王五", "bootstrapCashier");
        seedFixtures("A1001");
        dutyDAO.assign(DutyCode.financeApproval, "A2001");
        dutyDAO.assign(DutyCode.cashier, "A2001");
        dutyDAO.assign(DutyCode.cashier, "A3001");
        String claimant = token("A1001");
        String approver = token("A2001");
        String cashier = token("A3001");

        // 2. 走到「已声明已办理」
        String created = mockMvc.perform(post("/api/agent/applications")
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"下周去北京出差\",\"costCenter\":\"" + COST_CENTER
                                + "\",\"amount\":3500}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long applicationId = JsonPathValue.id(created);
        mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("pending"));

        String approvalWork = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String approvalDetail = taskDetail(approver, JsonPathValue.taskId(approvalWork, "advanceApproval"));
        long approvalId = JsonPathValue.objectId(approvalDetail);
        mockMvc.perform(post("/api/agent/approvals/" + approvalId + "/approve")
                        .header(BEARER, "Bearer " + approver)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"同意\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.approval.outcome").value("APPROVED"));

        String cashierWork = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String cashierDetail = taskDetail(cashier, JsonPathValue.taskId(cashierWork, "arrangementPending"));
        long arrangementId = JsonPathValue.objectId(cashierDetail);
        mockMvc.perform(post("/api/agent/arrangements/" + arrangementId + "/declare")
                        .header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.arrangement.status").value("declared"));

        // 3. 导入一笔同额、同对方账号、同基准日的流水 → 候选恰好是它
        long statementId = importStatement("B-A1001-3500", "6222-A1001", FundDirection.payment, "3500");
        mockMvc.perform(get("/api/agent/arrangements/" + arrangementId + "/candidates")
                        .header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(statementId))
                .andExpect(jsonPath("$.items[0].amount").value("3500"))
                .andExpect(jsonPath("$.items[0].fundDirection").value("payment"));

        // 4. 自动匹配成立：净额等于安排金额，匹配组给出解除动作
        String matched = mockMvc.perform(post("/api/agent/matches/auto")
                        .header(BEARER, "Bearer " + cashier)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + arrangementId + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.netAmount").value("3500"))
                .andExpect(jsonPath("$.currency").value("CNY"))
                .andExpect(jsonPath("$.actions.actions[0].action").value("release"))
                .andReturn().getResponse().getContentAsString();
        long matchId = JsonPathValue.id(matched);

        // 5. 放款登记已在执行确认时成立：申请转为已放款，不依赖匹配；
        //    已放款且仍欠款时，申请侧唯一的动作是「发起结清退款」（UC-01-03 步骤 1、REV-EXP-15）
        mockMvc.perform(get("/api/agent/applications/" + applicationId).header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("disbursed"))
                .andExpect(jsonPath("$.application.balance").value("3500"))
                .andExpect(jsonPath("$.application.actions.actions.length()").value(1))
                .andExpect(jsonPath("$.application.actions.actions[0].action").value("initiateRefund"));

        // 6. 匹配组可列出；付款匹配不作为收付登记依据，可解除且放款事实不变（§7.3、REV-EXP-54）
        mockMvc.perform(get("/api/agent/matches/active").header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(matchId));
        mockMvc.perform(post("/api/agent/matches/" + matchId + "/release")
                        .header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.actions.blockedReason").value("匹配已解除"));
        mockMvc.perform(get("/api/agent/arrangements/" + arrangementId).header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.arrangement.status").value("declared"));
        mockMvc.perform(get("/api/agent/applications/" + applicationId).header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("disbursed"));
    }

    // 解除匹配（V7）：没有消费方登记链路的安排，匹配组可整组解除并恢复待匹配。
    @Test
    void releasesUnusedMatchAndRestoresArrangement() throws Exception {
        // 1. 一笔独立付款安排（无来源单据），出纳声明并由助手人工匹配
        newEmployee("A3001", "王五", "bootstrapCashier");
        seedFixtures("A3001");
        dutyDAO.assign(DutyCode.cashier, "A3001");
        String cashier = token("A3001");
        FundArrangement arrangement = arrangementDAO.create(
                FundSourceRef.of(9001L, "test.AgentConfirmationSource"),
                FundDirection.payment, "6222-RELEASE", money("500"), new Date());
        mockMvc.perform(post("/api/agent/arrangements/" + arrangement.getId() + "/declare")
                        .header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.arrangement.actions.actions[0].action").value("matchAuto"));
        long statementId = importStatement("B-RELEASE-500", "6222-RELEASE", FundDirection.payment, "500");

        // 2. 人工匹配：由出纳指定流水
        String matched = mockMvc.perform(post("/api/agent/matches/manual")
                        .header(BEARER, "Bearer " + cashier)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + arrangement.getId() + ",\"statementIds\":[" + statementId + "]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.netAmount").value("500"))
                .andReturn().getResponse().getContentAsString();
        long matchId = JsonPathValue.id(matched);

        // 3. 解除：匹配组失效，安排回到「已声明」，可再次匹配
        mockMvc.perform(post("/api/agent/matches/" + matchId + "/release")
                        .header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.actions.blockedReason").value("匹配已解除"));
        mockMvc.perform(get("/api/agent/matches/active").header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());
        mockMvc.perform(get("/api/agent/arrangements/" + arrangement.getId()).header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.arrangement.status").value("declared"))
                .andExpect(jsonPath("$.arrangement.actions.actions[1].action").value("matchManual"));
    }

    private long importStatement(String bankRef, String counterpartyAccount, FundDirection direction, String amount) {
        BankStatementRow row = new BankStatementRow();
        row.setBankRef(bankRef);
        row.setCounterpartyAccount(counterpartyAccount);
        row.setCounterpartyName("张三");
        row.setFundDirection(direction);
        row.setAmount(money(amount));
        row.setOccurredAt(new Date());
        row.setRawContent(bankRef + "|" + amount);
        importService.importRows("agent.xls", "COMPANY-AGENT", "王五", new Date(), List.of(row));
        return statementDAO.findByAccountAndBankRef("COMPANY-AGENT", bankRef).getId();
    }

    // 令牌能力与账号权限是两条独立的门：员工令牌调审批端点 → 403（不是「看不到」而是「不能办」）。
    @Test
    void rejectsEmployeeTokenOnApprovalEndpoints() throws Exception {
        newEmployee("A1001", "张三", "bootstrapClaimant");
        String claimant = token("A1001");

        mockMvc.perform(get("/api/agent/approvals/1").header(BEARER, "Bearer " + claimant))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }

    // 只读令牌不能建草稿：提议是独立能力，不能靠读令牌顺手写。
    @Test
    void rejectsWriteWithoutProposeScope() throws Exception {
        newEmployee("A1001", "张三", "bootstrapClaimant");
        seedFixtures("A1001");
        String readOnly = tokenService.issue("A1001", Set.of(READ), "agent-sess-read", Duration.ofMinutes(15))
                .rawToken();

        mockMvc.perform(post("/api/agent/applications")
                        .header(BEARER, "Bearer " + readOnly)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"出差\",\"costCenter\":\"" + COST_CENTER + "\",\"amount\":100}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("AGENT_SCOPE_REQUIRED"));
    }

    // 确认是第三道门：有 propose 但没 confirm 的令牌，提交必须被拒绝，而不是「先办了再说」。
    @Test
    void rejectsSubmitWithoutConfirmScopeEvenInDevMode() throws Exception {
        newEmployee("A1001", "张三", "bootstrapClaimant");
        seedFixtures("A1001");
        String proposer = tokenService.issue("A1001", Set.of(READ, PROPOSE), "agent-sess-propose",
                Duration.ofMinutes(15)).rawToken();

        String created = mockMvc.perform(post("/api/agent/applications")
                        .header(BEARER, "Bearer " + proposer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"出差\",\"costCenter\":\"" + COST_CENTER + "\",\"amount\":100}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long applicationId = JsonPathValue.id(created);

        mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + proposer))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("CONFIRM_SCOPE_REQUIRED"));

        // 拒绝后既有事实不变：单据仍是草稿，没有被「半提交」
        mockMvc.perform(get("/api/agent/applications/" + applicationId)
                        .header(BEARER, "Bearer " + proposer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("draft"));
    }

    // 员工与助手都可能说费用归属的名称：写边界归一成编码，草稿里不存一个提交时才被拒的值。
    @Test
    void normalizesCostCenterNameToCodeOnCreate() throws Exception {
        // 1. 准备：申请人、审批人 + 本人可选的费用归属（编码 CC-AGT-1，名称「测试中心」）
        newEmployee("A1201", "张三", "bootstrapClaimant");
        newEmployee("A2201", "李四", "bootstrapApprover");
        seedFixtures("A1201");
        dutyDAO.assign(DutyCode.financeApproval, "A2201");
        String claimant = token("A1201");

        // 2. 用名称建草稿 → 落库的是编码，名称快照也取得到
        String created = mockMvc.perform(post("/api/agent/applications")
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON).characterEncoding("UTF-8")
                        .content("{\"purpose\":\"下周去北京出差\",\"costCenter\":\"测试中心\",\"amount\":800}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.costCenter").value(COST_CENTER))
                .andExpect(jsonPath("$.application.costCenterName").value("测试中心"))
                .andReturn().getResponse().getContentAsString();
        long applicationId = JsonPathValue.id(created);

        // 3. 检查：这份草稿能提交——名称不会被当成编码卡在「不在本人可选范围内」
        mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("pending"));
    }

    // 同一个名称对应多个编码时不猜：让对方给编码，草稿不留一个含义不明的归属。
    @Test
    void rejectsAmbiguousCostCenterName() throws Exception {
        // 1. 准备：本人可选两个同名费用归属
        newEmployee("A1301", "张三", "bootstrapClaimant");
        seedFixtures("A1301");
        costCenterDAO.create("CC-AGT-2", "测试中心");
        costCenterAssignmentDAO.grant("A1301", "CC-AGT-2");
        String claimant = token("A1301");

        // 2. 用名称建草稿 → 应被拒绝
        mockMvc.perform(post("/api/agent/applications")
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON).characterEncoding("UTF-8")
                        .content("{\"purpose\":\"下周去北京出差\",\"costCenter\":\"测试中心\",\"amount\":800}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("COST_CENTER_AMBIGUOUS"));

        // 3. 检查：拒绝后没有留下草稿
        mockMvc.perform(get("/api/agent/applications")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());
    }

    // 驳回后申请人仍有待办：被驳回待修改是申请人的任务，不是审批人的残留（UC-01-01 V3、REV-EXP-53）。
    @Test
    void rejectedAdvanceApplicationStaysInApplicantWork() throws Exception {
        // 1. 准备：申请人、审批人，额度与预算桩，职责已指定
        newEmployee("A1101", "张三", "bootstrapClaimant");
        newEmployee("A2101", "李四", "bootstrapApprover");
        seedFixtures("A1101");
        dutyDAO.assign(DutyCode.financeApproval, "A2101");
        dutyDAO.assign(DutyCode.cashier, "A2101");
        String claimant = token("A1101");
        String approver = token("A2101");

        // 2. 建草稿并提交 → 审批人任务清单出现
        String created = mockMvc.perform(post("/api/agent/applications")
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"赴上海出差\",\"costCenter\":\"" + COST_CENTER
                                + "\",\"amount\":800}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long applicationId = JsonPathValue.id(created);
        mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk());
        String approvalWork = mockMvc.perform(get("/api/agent/work")
                        .header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].taskType").value("advanceApproval"))
                .andReturn().getResponse().getContentAsString();
        long approvalId = JsonPathValue.objectId(taskDetail(approver,
                JsonPathValue.taskId(approvalWork, "advanceApproval")));

        // 3. 审批人驳回 → 申请人任务清单里出现这张申请的任务，详情给出修订/作废
        mockMvc.perform(post("/api/agent/approvals/" + approvalId + "/reject")
                        .header(BEARER, "Bearer " + approver)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"请补充公务事由\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.approval.outcome").value("REJECTED"));
        String claimantWork = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("advanceRevision"))
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get("/api/agent/work/" + JsonPathValue.taskId(claimantWork, "advanceRevision"))
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("expenseApplication"))
                .andExpect(jsonPath("$.objectId").value(applicationId))
                .andExpect(jsonPath("$.detail.actions.actions[0].action").value("revise"));

        // 4. 修订后重提 → 申请人任务清单清空，审批人重新拿到任务
        mockMvc.perform(post("/api/agent/applications/" + applicationId + "/revise")
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"赴上海出差（补充事由）\",\"costCenter\":\"" + COST_CENTER
                                + "\",\"amount\":800}"))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());
        mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].taskType").value("advanceApproval"));
    }

    // 通道自述：开发直连确认档，落锤由 confirm 能力放行（D7 的测试例外）
    @Test
    void meReportsDirectConfirmationMode() throws Exception {
        newEmployee("A9001", "钱七", "bootstrapClaimant");
        mockMvc.perform(get("/api/agent/me").header(BEARER, "Bearer " + token("A9001")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.confirmation").value("direct"));
    }

    // 借款人侧的备用金退款待办（UC-01-03 步骤 3–5、REV-EXP-56）：退款安排成立即在借款人待办里出现，
    // 出纳不收到退款「待办理」；借款人声明已办理后待办结束、退款转入出纳待匹配。
    @Test
    void refundAdvanceLandsInBorrowerWorkAndEndsOnDeclare() throws Exception {
        // 1. 准备：申请人、审批人、出纳，额度与预算桩，职责已指定
        newEmployee("A1201", "张三", "bootstrapClaimant");
        newEmployee("A2201", "李四", "bootstrapApprover");
        newEmployee("A3201", "王五", "bootstrapCashier");
        seedFixtures("A1201");
        dutyDAO.assign(DutyCode.financeApproval, "A2201");
        dutyDAO.assign(DutyCode.cashier, "A3201");
        String claimant = token("A1201");
        String approver = token("A2201");
        String cashier = token("A3201");

        // 2. 走完申请 → 审批 → 出纳放款声明 → 流水核对，出纳待办清空
        String created = mockMvc.perform(post("/api/agent/applications")
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"下周去北京出差\",\"costCenter\":\"" + COST_CENTER
                                + "\",\"amount\":3500}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long applicationId = JsonPathValue.id(created);
        mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk());
        String approvalWork = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long approvalId = JsonPathValue.objectId(taskDetail(approver,
                JsonPathValue.taskId(approvalWork, "advanceApproval")));
        mockMvc.perform(post("/api/agent/approvals/" + approvalId + "/approve")
                        .header(BEARER, "Bearer " + approver)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"同意\"}"))
                .andExpect(status().isOk());
        String cashierWork = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long arrangementId = JsonPathValue.objectId(taskDetail(cashier,
                JsonPathValue.taskId(cashierWork, "arrangementPending")));
        mockMvc.perform(post("/api/agent/arrangements/" + arrangementId + "/declare")
                        .header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk());
        importStatement("B-A1201-3500", "6222-A1201", FundDirection.payment, "3500");
        mockMvc.perform(post("/api/agent/matches/auto")
                        .header(BEARER, "Bearer " + cashier)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + arrangementId + "}"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                // 出纳侧没有退款待办理：待办理只覆盖付款方向（REV-EXP-56）
                .andExpect(jsonPath("$.items[?(@.taskType == 'arrangementPending')]").isEmpty());

        // 3. 借款人本人在助手通道发起结清（步骤 1–3）：自动作废空白草稿（REV-EXP-55），
        //    按实际往来余额形成退款安排，并建立「备用金退款待办理」待办（REV-EXP-56）
        mockMvc.perform(post("/api/agent/advance-settlements/" + applicationId + "/refund")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.settlement.amount").value("3500"))
                .andExpect(jsonPath("$.settlement.actions.actions[0].action").value("declareRefund"));
        // 3.1 重复发起 → 拒绝，既有安排不变（按余额生成的金额不会被改写）
        mockMvc.perform(post("/api/agent/advance-settlements/" + applicationId + "/refund")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("REFUND_ARRANGEMENT_EXISTS"));
        // 3.2 他人发起 → 按不存在处理，不暴露他人借款
        newEmployee("A1203", "赵六", "bootstrapClaimant");
        mockMvc.perform(post("/api/agent/advance-settlements/" + applicationId + "/refund")
                        .header(BEARER, "Bearer " + token("A1203")))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("APPLICATION_NOT_FOUND"));
        String refundWork = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("advanceRefund"))
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get("/api/agent/work/" + JsonPathValue.taskId(refundWork, "advanceRefund"))
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("advanceSettlement"))
                .andExpect(jsonPath("$.objectId").value(applicationId))
                .andExpect(jsonPath("$.detail.amount").value("3500"))
                .andExpect(jsonPath("$.detail.actions.actions[0].action").value("declareRefund"));
        mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                // 出纳侧没有退款待办理：待办理只覆盖付款方向（REV-EXP-56）
                .andExpect(jsonPath("$.items[?(@.taskType == 'arrangementPending')]").isEmpty());

        // 4. 详情里能读到应退金额与公司收款账号，不必先查结清页
        mockMvc.perform(get("/api/agent/advance-settlements/" + applicationId).header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.settlement.applicationId").value(applicationId))
                .andExpect(jsonPath("$.settlement.amount").value("3500"))
                .andExpect(jsonPath("$.settlement.companyAccountNo").isNotEmpty());

        // 5. 他人不能代借款人声明 → 按不存在处理，安排仍待办理
        newEmployee("A1202", "赵六", "bootstrapClaimant");
        mockMvc.perform(post("/api/agent/advance-settlements/" + applicationId + "/declare")
                        .header(BEARER, "Bearer " + token("A1202")))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("APPLICATION_NOT_FOUND"));

        // 6. 借款人声明已办理 → 退款待办结束，退款转入出纳的待匹配
        mockMvc.perform(post("/api/agent/advance-settlements/" + applicationId + "/declare")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.settlement.actions.actions").isEmpty())
                .andExpect(jsonPath("$.settlement.actions.blockedReason").value("退款安排已声明或已匹配"));
        mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());
        mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                // 退款转入出纳待匹配：出现一条 arrangementMatching，没有退款待办理
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("arrangementMatching"));

        // 7. 重复声明 → 拒绝，待办与安排状态不变
        mockMvc.perform(post("/api/agent/advance-settlements/" + applicationId + "/declare")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("REFUND_ARRANGEMENT_DECLARED"));
        mockMvc.perform(get("/api/agent/advance-settlements/" + applicationId).header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.settlement.amount").value("3500"))
                .andExpect(jsonPath("$.settlement.actions.blockedReason").value("退款安排已声明或已匹配"));
    }

    // 任务详情入口：清单只给任务壳，办理对象与可办动作都在这里
    private String taskDetail(String token, long taskId) throws Exception {
        return mockMvc.perform(get("/api/agent/work/" + taskId).header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
    }

    private String token(String accountId) {
        return tokenService.issue(accountId, Set.of(READ, PROPOSE, CONFIRM),
                "agent-sess-" + accountId, Duration.ofMinutes(15)).rawToken();
    }

    // 建档 + 开通角色 + 完成首改（与页面通道的测试同一套准备口径）
    private void newEmployee(String employeeId, String name, String role) {
        employeeService.createEmployee(employeeId, name, "6222-" + employeeId, name);
        Account account = accountDAO.findByAccountId(employeeId);
        assertNotNull(account, "建档应同时开通同工号账号");
        account.resetToTemporaryPassword(TEMP_PASSWORD);
        account.changeOwnPassword(TEMP_PASSWORD, FINAL_PASSWORD);
        switch (role) {
            case "bootstrapApprover" -> catalogService.bootstrapExpenseApprover(employeeId);
            case "bootstrapCashier" -> catalogService.bootstrapCashier(employeeId);
            default -> catalogService.bootstrapExpenseClaimant(employeeId);
        }
    }

    private void seedFixtures(String employeeId) {
        costCenterDAO.create(COST_CENTER, "测试中心");
        costCenterAssignmentDAO.grant(employeeId, COST_CENTER);
        quotaDAO.create(employeeId, "CNY", money("10000"), 3, money("30000"));
        budgetDAO.create(COST_CENTER, "CNY", money("100000"));
    }

    private Money money(String amount) {
        Money money = new Money();
        money.setAmount(new BigDecimal(amount));
        money.setCurrency("CNY");
        return money;
    }

    // 只取响应里的 id，避免为一行判据引入整套 JSON 解析依赖
    static final class JsonPathValue {
        private JsonPathValue() {
        }

        static long id(String json) {
            return numberAfter(json, "\"id\":");
        }

        static long objectId(String json) {
            return numberAfter(json, "\"objectId\":");
        }

        // 清单一行一个任务：按任务类型定位行，再取该行自己的 taskId
        static long taskId(String json, String taskType) {
            int at = json.indexOf("\"taskType\":\"" + taskType + "\"");
            assertTrue(at >= 0, "任务清单里应有 " + taskType + "：" + json);
            int idAt = json.lastIndexOf("\"taskId\":", at);
            assertTrue(idAt >= 0, "任务行应带 taskId：" + json);
            return numberAfter(json.substring(idAt), "\"taskId\":");
        }

        private static long numberAfter(String json, String key) {
            int at = json.indexOf(key);
            assertTrue(at >= 0, "响应里应有 " + key + " 字段：" + json);
            int start = at + key.length();
            int end = start;
            while (end < json.length() && Character.isDigit(json.charAt(end))) {
                end++;
            }
            assertFalse(json.substring(start, end).isEmpty(), "id 不应为空");
            return Long.parseLong(json.substring(start, end));
        }
    }
}
