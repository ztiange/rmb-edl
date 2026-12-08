package rmb.agent;

import static org.junit.jupiter.api.Assertions.assertNotNull;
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

import com.jayway.jsonpath.JsonPath;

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
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.organization.DutyAssignmentDAO;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.EmployeeService;

/**
 * 会话内确认（A 档）：提交类落锤动作先返回服务端生成的待确认摘要，员工看过再落锤。
 *
 * 覆盖：首次调用不执行且返回摘要 → 未确认时事实不变 → 带确认凭据重试才提交 →
 * 同一凭据只能用一次 → 凭据绑定对象 → 凭据绑定员工看过的摘要内容（意见变了就作废）→
 * 自动匹配绑定候选流水集合（候选增减就作废）→
 * 没有 confirm 能力的令牌照样能走这条通道。
 * 正式环境的页面确认边界由 AgentApiTest 的默认配置守护（两个开关都关）。
 */
@SpringBootTest(classes = AgentApplication.class, properties = {
        "db.url=jdbc:hsqldb:mem=rmb-agent-confirm-in-chat;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.channel=agent",
        "app.audit.file=target/agent-audit-confirm-in-chat.jsonl",
        "app.dev.seed=false",
        // 会话内确认打开；直连确认关闭——落锤必须经过「看摘要 → 带凭据重试」
        "rmb.agent.confirm-in-chat=true",
        "rmb.agent.dev-direct-confirm=false"
})
@Transactional
class AgentConfirmInChatTest {

    private static final String BEARER = "Authorization";
    private static final String READ = "read";
    private static final String PROPOSE = "propose";
    private static final String CONFIRM = "confirm";
    private static final String CONFIRM_HEADER = "X-RMB-Confirm";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";
    private static final String COST_CENTER = "CC-CONFIRM-1";
    private static final String EMPLOYEE_ID = "C1001";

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
    private CostCenterFixtureDAO costCenterDAO;

    @Autowired
    private EmployeeCostCenterAssignmentFixtureDAO costCenterAssignmentDAO;

    @Autowired
    private QuotaRuleFixtureDAO quotaDAO;

    @Autowired
    private BudgetFixtureDAO budgetDAO;

    @Autowired
    private DutyAssignmentDAO dutyDAO;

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

    // 会话内确认主链路：提交申请 → 428 摘要 → 事实仍是草稿 → 带凭据重试 → 待审批 → 凭据不可重放
    @Test
    void submitRequiresVisibleConfirmationThenExecutesOnce() throws Exception {
        newEmployee(EMPLOYEE_ID, "张三", "bootstrapClaimant");
        // 提交要解析审批责任人：财务审批职责必须已指定到有该角色的员工
        newEmployee("C2001", "李四", "bootstrapApprover");
        dutyDAO.assign(DutyCode.financeApproval, "C2001");
        dutyDAO.assign(DutyCode.cashier, "C2001");
        seedFixtures(EMPLOYEE_ID);
        String claimant = token(EMPLOYEE_ID, Set.of(READ, PROPOSE, CONFIRM));

        // 0. 通道自述：落锤走会话内确认，不需要额外能力（令牌里有没有 confirm 都不影响）
        mockMvc.perform(get("/api/agent/me").header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.confirmation").value("in-chat"));

        // 1. 建草稿
        String created = mockMvc.perform(post("/api/agent/applications")
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON).characterEncoding("UTF-8")
                        .content("{\"purpose\":\"下周去北京出差\",\"costCenter\":\"" + COST_CENTER
                                + "\",\"amount\":3500}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("draft"))
                .andReturn().getResponse().getContentAsString();
        long applicationId = number(created, "$.application.id");

        // 2. 首次提交：不执行，返回服务端生成的待确认摘要
        String asked = mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().is(428))
                .andExpect(jsonPath("$.code").value("CONFIRM_IN_CHAT_REQUIRED"))
                .andExpect(jsonPath("$.confirmation.action").value("submitApplication"))
                .andExpect(jsonPath("$.confirmation.objectType").value("application"))
                .andExpect(jsonPath("$.confirmation.objectId").value(applicationId))
                .andExpect(jsonPath("$.confirmation.title").value("提交备用金申请"))
                .andExpect(jsonPath("$.confirmation.items[1].value").value("下周去北京出差"))
                .andExpect(jsonPath("$.confirmation.items[2].value").value("3500 CNY"))
                .andExpect(jsonPath("$.confirmation.items[4].value").value("进入审批，等待审批人处理；提交后不可修改"))
                .andReturn().getResponse().getContentAsString();
        String proposalId = JsonPath.read(asked, "$.confirmation.proposalId");
        assertNotNull(proposalId, "首次提交必须给出确认凭据");

        // 3. 未确认前事实不变：仍是草稿，没有被「半提交」
        mockMvc.perform(get("/api/agent/applications/" + applicationId)
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("draft"));

        // 4. 带确认凭据重试：这一次才真正提交
        mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + claimant)
                        .header(CONFIRM_HEADER, proposalId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("pending"));

        // 5. 同一凭据不能用第二次：已完成的事实不因重放再次变化
        mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + claimant)
                        .header(CONFIRM_HEADER, proposalId))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("CONFIRMATION_INVALID"));
    }

    // 确认凭据绑定对象：拿 A 的摘要去提交 B，必须被拒绝
    @Test
    void confirmationIsBoundToItsObject() throws Exception {
        newEmployee(EMPLOYEE_ID, "张三", "bootstrapClaimant");
        seedFixtures(EMPLOYEE_ID);
        String claimant = token(EMPLOYEE_ID, Set.of(READ, PROPOSE, CONFIRM));

        long first = draft(claimant, "出差甲", 100);
        long second = draft(claimant, "出差乙", 200);

        String asked = mockMvc.perform(post("/api/agent/applications/" + first + "/submit")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().is(428))
                .andReturn().getResponse().getContentAsString();
        String proposalId = JsonPath.read(asked, "$.confirmation.proposalId");

        mockMvc.perform(post("/api/agent/applications/" + second + "/submit")
                        .header(BEARER, "Bearer " + claimant)
                        .header(CONFIRM_HEADER, proposalId))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("CONFIRMATION_MISMATCH"));

        // 拒绝后两张单据都仍是草稿
        for (long id : new long[] {first, second}) {
            mockMvc.perform(get("/api/agent/applications/" + id).header(BEARER, "Bearer " + claimant))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.application.status").value("draft"));
        }
    }

    // 没有 confirm 能力的令牌照样能走会话内确认：边界由开关与「先看摘要、带凭据重试」保证，不靠令牌能力
    @Test
    void confirmInChatDoesNotRequireConfirmScope() throws Exception {
        newEmployee(EMPLOYEE_ID, "张三", "bootstrapClaimant");
        newEmployee("C2001", "李四", "bootstrapApprover");
        dutyDAO.assign(DutyCode.financeApproval, "C2001");
        dutyDAO.assign(DutyCode.cashier, "C2001");
        seedFixtures(EMPLOYEE_ID);
        String proposer = token(EMPLOYEE_ID, Set.of(READ, PROPOSE));
        long applicationId = draft(proposer, "出差", 100);

        // 1. 首次提交仍不执行，只给摘要
        String asked = mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + proposer))
                .andExpect(status().is(428))
                .andExpect(jsonPath("$.code").value("CONFIRM_IN_CHAT_REQUIRED"))
                .andReturn().getResponse().getContentAsString();
        String proposalId = JsonPath.read(asked, "$.confirmation.proposalId");

        // 2. 未确认前事实不变
        mockMvc.perform(get("/api/agent/applications/" + applicationId).header(BEARER, "Bearer " + proposer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("draft"));

        // 3. 带凭据重试才落锤
        mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + proposer)
                        .header(CONFIRM_HEADER, proposalId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("pending"));
    }

    // 审批同样要先看摘要：审批人拿到的是申请人、事由、金额与意见，而不是一句 403
    @Test
    void approvalRequiresVisibleConfirmationToo() throws Exception {
        newEmployee(EMPLOYEE_ID, "张三", "bootstrapClaimant");
        newEmployee("C2001", "李四", "bootstrapApprover");
        dutyDAO.assign(DutyCode.financeApproval, "C2001");
        dutyDAO.assign(DutyCode.cashier, "C2001");
        seedFixtures(EMPLOYEE_ID);
        String claimant = token(EMPLOYEE_ID, Set.of(READ, PROPOSE, CONFIRM));
        String approver = token("C2001", Set.of(READ, PROPOSE, CONFIRM));

        // 1. 申请人建草稿并走会话内确认提交
        long applicationId = draft(claimant, "下周去北京出差", 3500);
        String asked = mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().is(428))
                .andReturn().getResponse().getContentAsString();
        String submitProposal = JsonPath.read(asked, "$.confirmation.proposalId");
        mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + claimant)
                        .header(CONFIRM_HEADER, submitProposal))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("pending"));

        // 2. 审批人从任务清单拿到 taskId，再从详情里领出审批单 id
        String work = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].taskType").value("advanceApproval"))
                .andReturn().getResponse().getContentAsString();
        Number taskId = JsonPath.read(work, "$.items[0].taskId");
        Number approvalId = JsonPath.read(mockMvc.perform(get("/api/agent/work/" + taskId)
                        .header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("advanceApproval"))
                .andReturn().getResponse().getContentAsString(), "$.objectId");

        // 3. 直接批准：不执行，返回摘要
        String approvalAsked = mockMvc.perform(post("/api/agent/approvals/" + approvalId + "/approve")
                        .header(BEARER, "Bearer " + approver)
                        .contentType(MediaType.APPLICATION_JSON).characterEncoding("UTF-8")
                        .content("{\"comment\":\"同意\"}"))
                .andExpect(status().is(428))
                .andExpect(jsonPath("$.code").value("CONFIRM_IN_CHAT_REQUIRED"))
                .andExpect(jsonPath("$.confirmation.action").value("approve"))
                .andExpect(jsonPath("$.confirmation.items[1].value").value("张三（C1001）"))
                .andExpect(jsonPath("$.confirmation.items[3].value").value("3500 CNY"))
                .andExpect(jsonPath("$.confirmation.items[4].value").value("同意"))
                .andReturn().getResponse().getContentAsString();
        String approveProposal = JsonPath.read(approvalAsked, "$.confirmation.proposalId");

        // 4. 未确认时审批单仍是待办
        mockMvc.perform(get("/api/agent/approvals/" + approvalId).header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.approval.outcome").value("PENDING"));

        // 5. 带凭据重试：这次才真正批准
        mockMvc.perform(post("/api/agent/approvals/" + approvalId + "/approve")
                        .header(BEARER, "Bearer " + approver)
                        .header(CONFIRM_HEADER, approveProposal)
                        .contentType(MediaType.APPLICATION_JSON).characterEncoding("UTF-8")
                        .content("{\"comment\":\"同意\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.approval.outcome").value("APPROVED"));
    }

    // 凭据绑定员工看过的摘要：意见从「同意」改「不同意」，旧凭据必须作废而不是按新意见落锤
    @Test
    void confirmationIsBoundToDisplayedMaterial() throws Exception {
        newEmployee(EMPLOYEE_ID, "张三", "bootstrapClaimant");
        newEmployee("C2001", "李四", "bootstrapApprover");
        dutyDAO.assign(DutyCode.financeApproval, "C2001");
        dutyDAO.assign(DutyCode.cashier, "C2001");
        seedFixtures(EMPLOYEE_ID);
        String claimant = token(EMPLOYEE_ID, Set.of(READ, PROPOSE, CONFIRM));
        String approver = token("C2001", Set.of(READ, PROPOSE, CONFIRM));

        // 1. 申请人走会话内确认提交，产生待审批任务
        long applicationId = draft(claimant, "下周去北京出差", 3500);
        String submitAsked = mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().is(428))
                .andReturn().getResponse().getContentAsString();
        String submitProposalId = JsonPath.read(submitAsked, "$.confirmation.proposalId");
        mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + claimant)
                        .header(CONFIRM_HEADER, submitProposalId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("pending"));

        // 2. 审批人领出审批单
        String work = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        Number taskId = JsonPath.read(work, "$.items[0].taskId");
        Number approvalId = JsonPath.read(mockMvc.perform(get("/api/agent/work/" + taskId)
                        .header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(), "$.objectId");

        // 3. 按「同意」生成摘要
        String asked = mockMvc.perform(post("/api/agent/approvals/" + approvalId + "/approve")
                        .header(BEARER, "Bearer " + approver)
                        .contentType(MediaType.APPLICATION_JSON).characterEncoding("UTF-8")
                        .content("{\"comment\":\"同意\"}"))
                .andExpect(status().is(428))
                .andExpect(jsonPath("$.confirmation.items[4].value").value("同意"))
                .andReturn().getResponse().getContentAsString();
        String proposalId = JsonPath.read(asked, "$.confirmation.proposalId");

        // 4. 换成「不同意」再带旧凭据：摘要对不上，拒绝且审批单仍待办
        mockMvc.perform(post("/api/agent/approvals/" + approvalId + "/approve")
                        .header(BEARER, "Bearer " + approver)
                        .header(CONFIRM_HEADER, proposalId)
                        .contentType(MediaType.APPLICATION_JSON).characterEncoding("UTF-8")
                        .content("{\"comment\":\"不同意\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("CONFIRMATION_MISMATCH"));
        mockMvc.perform(get("/api/agent/approvals/" + approvalId).header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.approval.outcome").value("PENDING"));

        // 5. 重新按新意见确认：先拿新摘要，再原样重试才落锤
        String reAsked = mockMvc.perform(post("/api/agent/approvals/" + approvalId + "/approve")
                        .header(BEARER, "Bearer " + approver)
                        .contentType(MediaType.APPLICATION_JSON).characterEncoding("UTF-8")
                        .content("{\"comment\":\"不同意\"}"))
                .andExpect(status().is(428))
                .andExpect(jsonPath("$.confirmation.items[4].value").value("不同意"))
                .andReturn().getResponse().getContentAsString();
        String reProposalId = JsonPath.read(reAsked, "$.confirmation.proposalId");
        mockMvc.perform(post("/api/agent/approvals/" + approvalId + "/approve")
                        .header(BEARER, "Bearer " + approver)
                        .header(CONFIRM_HEADER, reProposalId)
                        .contentType(MediaType.APPLICATION_JSON).characterEncoding("UTF-8")
                        .content("{\"comment\":\"不同意\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.approval.outcome").value("APPROVED"));
    }

    // 自动匹配的摘要绑定候选流水集合：员工看完摘要后候选增减，旧凭据必须作废
    @Test
    void autoMatchBindsCandidateSet() throws Exception {
        newEmployee(EMPLOYEE_ID, "张三", "bootstrapClaimant");
        newEmployee("C2001", "李四", "bootstrapApprover");
        newEmployee("C3001", "王五", "bootstrapCashier");
        dutyDAO.assign(DutyCode.financeApproval, "C2001");
        dutyDAO.assign(DutyCode.cashier, "C3001");
        seedFixtures(EMPLOYEE_ID);
        String claimant = token(EMPLOYEE_ID, Set.of(READ, PROPOSE));
        String approver = token("C2001", Set.of(READ, PROPOSE));
        String cashier = token("C3001", Set.of(READ, PROPOSE));

        // 1. 提交、批准都走会话内确认，走到出纳待办理
        long applicationId = draft(claimant, "下周去北京出差", 3500);
        String submitAsked = mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().is(428))
                .andReturn().getResponse().getContentAsString();
        String submitProposalId = JsonPath.read(submitAsked, "$.confirmation.proposalId");
        mockMvc.perform(post("/api/agent/applications/" + applicationId + "/submit")
                        .header(BEARER, "Bearer " + claimant)
                        .header(CONFIRM_HEADER, submitProposalId))
                .andExpect(status().isOk());

        String approvalWork = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].taskType").value("advanceApproval"))
                .andReturn().getResponse().getContentAsString();
        long approvalTaskId = number(approvalWork, "$.items[0].taskId");
        long approvalId = number(mockMvc.perform(get("/api/agent/work/" + approvalTaskId)
                        .header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(), "$.objectId");
        String approveAsked = mockMvc.perform(post("/api/agent/approvals/" + approvalId + "/approve")
                        .header(BEARER, "Bearer " + approver)
                        .contentType(MediaType.APPLICATION_JSON).characterEncoding("UTF-8")
                        .content("{\"comment\":\"同意\"}"))
                .andExpect(status().is(428))
                .andReturn().getResponse().getContentAsString();
        String approveProposalId = JsonPath.read(approveAsked, "$.confirmation.proposalId");
        mockMvc.perform(post("/api/agent/approvals/" + approvalId + "/approve")
                        .header(BEARER, "Bearer " + approver)
                        .header(CONFIRM_HEADER, approveProposalId)
                        .contentType(MediaType.APPLICATION_JSON).characterEncoding("UTF-8")
                        .content("{\"comment\":\"同意\"}"))
                .andExpect(status().isOk());

        // 2. 出纳声明已办理（会话内确认），进入待匹配
        String cashierWork = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].taskType").value("arrangementPending"))
                .andReturn().getResponse().getContentAsString();
        long cashierTaskId = number(cashierWork, "$.items[0].taskId");
        long arrangementId = number(mockMvc.perform(get("/api/agent/work/" + cashierTaskId)
                        .header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(), "$.objectId");
        String declareAsked = mockMvc.perform(post("/api/agent/arrangements/" + arrangementId + "/declare")
                        .header(BEARER, "Bearer " + cashier))
                .andExpect(status().is(428))
                .andReturn().getResponse().getContentAsString();
        String declareProposalId = JsonPath.read(declareAsked, "$.confirmation.proposalId");
        mockMvc.perform(post("/api/agent/arrangements/" + arrangementId + "/declare")
                        .header(BEARER, "Bearer " + cashier)
                        .header(CONFIRM_HEADER, declareProposalId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.arrangement.status").value("declared"));

        // 3. 导入一笔候选流水；自动匹配先给摘要，候选 1 笔
        importStatement("B-C1001-3500", "6222-" + EMPLOYEE_ID, FundDirection.payment, "3500");
        String asked = mockMvc.perform(post("/api/agent/matches/auto")
                        .header(BEARER, "Bearer " + cashier)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + arrangementId + "}"))
                .andExpect(status().is(428))
                .andExpect(jsonPath("$.confirmation.action").value("matchAuto"))
                .andExpect(jsonPath("$.confirmation.items[3].value").value("1 笔"))
                .andReturn().getResponse().getContentAsString();
        String proposalId = JsonPath.read(asked, "$.confirmation.proposalId");

        // 4. 看完摘要后候选集合变了：同对方账号、同基准日期的第二笔流水入库
        importStatement("B-C1001-100", "6222-" + EMPLOYEE_ID, FundDirection.payment, "100");

        // 5. 旧凭据作废：不得按新候选自动选取，也不得产生任何匹配
        mockMvc.perform(post("/api/agent/matches/auto")
                        .header(BEARER, "Bearer " + cashier)
                        .header(CONFIRM_HEADER, proposalId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + arrangementId + "}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("CONFIRMATION_MISMATCH"));
        mockMvc.perform(get("/api/agent/matches/active").header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());
        mockMvc.perform(get("/api/agent/arrangements/" + arrangementId).header(BEARER, "Bearer " + cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.arrangement.status").value("declared"));

        // 6. 按当前候选重新确认：摘要显示 2 笔，原样重试才落锤
        String reAsked = mockMvc.perform(post("/api/agent/matches/auto")
                        .header(BEARER, "Bearer " + cashier)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + arrangementId + "}"))
                .andExpect(status().is(428))
                .andExpect(jsonPath("$.confirmation.items[3].value").value("2 笔"))
                .andReturn().getResponse().getContentAsString();
        String reProposalId = JsonPath.read(reAsked, "$.confirmation.proposalId");
        mockMvc.perform(post("/api/agent/matches/auto")
                        .header(BEARER, "Bearer " + cashier)
                        .header(CONFIRM_HEADER, reProposalId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + arrangementId + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.netAmount").value("3500"));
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
        importService.importRows("agent-confirm.xls", "COMPANY-CONFIRM", "王五", new Date(), List.of(row));
        return statementDAO.findByAccountAndBankRef("COMPANY-CONFIRM", bankRef).getId();
    }

    private long draft(String token, String purpose, int amount) throws Exception {
        String created = mockMvc.perform(post("/api/agent/applications")
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).characterEncoding("UTF-8")
                        .content("{\"purpose\":\"" + purpose + "\",\"costCenter\":\"" + COST_CENTER
                                + "\",\"amount\":" + amount + "}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return number(created, "$.application.id");
    }

    // JSON 里的小整数会被解析成 Integer，统一按 Number 取值再转 long
    private long number(String json, String path) {
        Number value = JsonPath.read(json, path);
        return value.longValue();
    }

    private String token(String accountId, Set<String> scopes) {
        return tokenService.issue(accountId, scopes, "agent-sess-confirm-" + accountId,
                Duration.ofMinutes(15)).rawToken();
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
}
