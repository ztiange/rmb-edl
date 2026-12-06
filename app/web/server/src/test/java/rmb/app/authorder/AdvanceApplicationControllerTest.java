package rmb.app.authorder;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import com.jayway.jsonpath.JsonPath;

import rmb.app.web.auth.AuthInterceptor;
import rmb.app.web.task.TaskJson;
import rmb.domain.Money;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.authorder.AdvanceApplicationDAO;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.domain.authorder.ExpenseApplicationApprovalService;
import rmb.domain.external.BudgetFixtureDAO;
import rmb.domain.external.CostCenterFixtureDAO;
import rmb.domain.external.EmployeeCostCenterAssignmentFixtureDAO;
import rmb.domain.external.QuotaRuleFixtureDAO;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.DutyAssignmentDAO;
import rmb.domain.organization.EmployeeService;

// 备用金申请至放款安排形成（步骤 5，UC-01-01 步骤 1–7、V1、V2、V3、V5、V7、V10）：
// 经真实拦截器与权限门禁走 MockMvc，验证提交即占用预算并建审批待办、审批通过后申请生效并自动形成
// 待办理放款安排、驳回释放预算并可修订重提、预算不足与职责未指定阻断提交、他人代办与收款账户缺失拒绝。
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem:rmb-app-advance;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        // 关闭开发种子：本类需要「职责未指定」与独立额度/预算作为初始事实
        "app.dev.seed=false"
})
@Transactional
class AdvanceApplicationControllerTest {

    private static final String CSRF_HEADER = "X-Requested-With";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";
    private static final String BASE = "/api/authorder/advance-applications";
    private static final String APPROVAL_BASE = "/api/authorder/advance-approvals";
    private static final String TASKS = "/api/tasks";
    private static final String APPLICATION_SOURCE = "rmb.domain.authorder.AdvanceApplication";

    @Autowired
    private WebApplicationContext webContext;

    private MockMvc mockMvc;

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private AccessCatalogService catalogService;

    @Autowired
    private EmployeeService employeeService;

    @Autowired
    private DutyAssignmentDAO dutyDAO;

    @Autowired
    private AdvanceApplicationDAO applicationDAO;

    @Autowired
    private ExpenseApplicationApprovalService approvalService;

    @Autowired
    private FundArrangementDAO arrangementDAO;

    @Autowired
    private CostCenterFixtureDAO costCenterDAO;

    @Autowired
    private EmployeeCostCenterAssignmentFixtureDAO costCenterAssignmentDAO;

    @Autowired
    private QuotaRuleFixtureDAO quotaDAO;

    @Autowired
    private BudgetFixtureDAO budgetDAO;

    @BeforeEach
    void setUpMockMvc() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    // 主流程：保存草稿、修改、提交（占预算并建待办）、审批全额通过 → 申请生效并形成待办理放款安排（步骤 1–7、V1）。
    @Test
    void submitsAdvanceThenApprovalFormsPendingArrangement() throws Exception {
        // 1. 准备：申请人、审批人与出纳；额度与部门预算桩，财务审批与出纳职责已指定
        String costCenter = "CC-ADV-1";
        MockHttpSession applicant = sessionOf(newClaimant("A1001", "张三", "6222-A1001"));
        MockHttpSession approver = sessionOf(newApprover("A2001", "李四", "6222-A2001"));
        MockHttpSession cashier = sessionOf(newCashier("A3001", "王五", "6222-A3001"));
        seedFixtures("A1001", costCenter, "100000");
        dutyDAO.assign(DutyCode.financeApproval, "A2001");
        dutyDAO.assign(DutyCode.cashier, "A2001");
        dutyDAO.assign(DutyCode.cashier, "A3001");

        // 2. 表单前置信息：收款账户来自员工档案，费用归属与单笔上限来自外部系统
        mockMvc.perform(get(BASE + "/options").session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.employeeId").value("A1001"))
                .andExpect(jsonPath("$.receivingAccountNo").value("6222-A1001"))
                .andExpect(jsonPath("$.costCenters[0].code").value(costCenter))
                .andExpect(jsonPath("$.singleLimit").value(10000));

        // 3. 保存草稿 → 可修改，收款账户已快照
        MvcResult created = mockMvc.perform(post(BASE)
                        .session(applicant)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(material("出差调研", costCenter, "1000")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.amount").value(1000))
                .andExpect(jsonPath("$.receivingAccountName").value("张三"))
                .andReturn();
        long applicationId = idOf(created);

        // 4. 整体修改草稿 → 方案身份不变，金额替换（V1）
        mockMvc.perform(put(BASE + "/" + applicationId)
                        .session(applicant)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(material("出差调研（改）", costCenter, "1200")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(applicationId))
                .andExpect(jsonPath("$.amount").value(1200))
                .andExpect(jsonPath("$.status").value("draft"));

        // 5. 提交 → 材料冻结、预算占用 1200、同一形式建立审批流程并待财务审批（步骤 3–4）
        mockMvc.perform(post(BASE + "/" + applicationId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("pending"))
                .andExpect(jsonPath("$.approvalOutcome").value("PENDING"));
        assertAmount("98800", available(costCenter));
        AdvanceApplication application = applicationDAO.findById(applicationId);
        assertTrue(Boolean.TRUE.equals(application.getCurrentProposal().isSubmitted()));

        // 6. 统一任务清单只呈现财务审批人名下的审批任务；批准只接受全额，金额不可由审批人调整
        mockMvc.perform(get(TASKS).session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.taskType == 'advanceApproval')]").isEmpty());
        String approverTasks = mockMvc.perform(get(TASKS).session(approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("advanceApproval"))
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get(TASKS + "/" + TaskJson.taskId(approverTasks, "advanceApproval")).session(approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("advanceApproval"))
                .andExpect(jsonPath("$.detail.applicantName").value("张三"))
                .andExpect(jsonPath("$.detail.amount").value(1200))
                .andExpect(jsonPath("$.detail.dutyLabel").value("财务审批"));
        long approvalId = approvalIdOf(application);
        mockMvc.perform(post(APPROVAL_BASE + "/" + approvalId + "/approve")
                        .session(approver)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"同意备用金申请\",\"amount\":1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.outcome").value("APPROVED"));

        // 7. 申请生效、材料定格、预算继续占用（步骤 6）
        mockMvc.perform(get(BASE + "/" + applicationId).session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("awaitingFund"))
                .andExpect(jsonPath("$.effectiveAt").isNotEmpty())
                .andExpect(jsonPath("$.amount").value(1200));
        assertAmount("98800", available(costCenter));

        // 8. 以生效申请为来源自动形成待办理放款安排，金额与收款账户取自已生效形式（步骤 7）
        FundArrangement arrangement = arrangementDAO.findBySource(applicationId, APPLICATION_SOURCE);
        assertNotNull(arrangement);
        assertTrue(Boolean.TRUE.equals(arrangement.isPending()));
        assertEquals(FundDirection.payment, arrangement.getFundDirection());
        assertEquals("6222-A1001", arrangement.getCounterpartyAccount());
        assertAmount("1200", arrangement.getAmount().getAmount());

        // 9. 出纳的任务清单里出现付款办理任务，详情给出安排事实；申请人名下没有这条任务
        mockMvc.perform(get(TASKS).session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.taskType == 'arrangementPending')]").isEmpty());
        String cashierTasks = mockMvc.perform(get(TASKS).session(cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("arrangementPending"))
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get(TASKS + "/" + TaskJson.taskId(cashierTasks, "arrangementPending")).session(cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("fundArrangement"))
                .andExpect(jsonPath("$.detail.sourceDescription").value("出差调研（改）"))
                .andExpect(jsonPath("$.detail.fundDirection").value("payment"))
                .andExpect(jsonPath("$.detail.counterpartyAccount").value("6222-A1001"))
                .andExpect(jsonPath("$.detail.amount").value(1200));
    }

    // 驳回释放预算并保留原流程；修订复制内容建立新方案，重提重新占用并形成新审批（V3）。
    @Test
    void rejectionReleasesBudgetAndRevisionResubmits() throws Exception {
        // 1. 准备并提交 1000 元 → 预算占用 1000
        String costCenter = "CC-ADV-2";
        MockHttpSession applicant = sessionOf(newClaimant("A1002", "张三", "6222-A1002"));
        MockHttpSession approver = sessionOf(newApprover("A2002", "李四", "6222-A2002"));
        seedFixtures("A1002", costCenter, "100000");
        dutyDAO.assign(DutyCode.financeApproval, "A2002");
        dutyDAO.assign(DutyCode.cashier, "A2002");
        long applicationId = createAndSubmit(applicant, "出差调研", costCenter, "1000");
        assertAmount("99000", available(costCenter));
        AdvanceApplication application = applicationDAO.findById(applicationId);
        long firstApprovalId = approvalIdOf(application);

        // 2. 驳回 → 本轮预算全额释放，申请退回可修改状态，原流程保留终态（V3 5.a–5.b）
        mockMvc.perform(post(APPROVAL_BASE + "/" + firstApprovalId + "/reject")
                        .session(approver)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"请补充公务事由\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.outcome").value("REJECTED"));
        assertAmount("100000", available(costCenter));
        mockMvc.perform(get(BASE + "/" + applicationId).session(applicant))
                .andExpect(jsonPath("$.status").value("rejected"))
                .andExpect(jsonPath("$.approvalOutcome").value("REJECTED"));
        assertNull(arrangementDAO.findBySource(applicationId, APPLICATION_SOURCE));

        // 3. 员工修订 → 复制业务内容建立新方案与新技术形式，旧方案与旧流程不改写（V3 回到步骤 1–3）
        mockMvc.perform(post(BASE + "/" + applicationId + "/revise")
                        .session(applicant)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(material("出差调研（补充事由）", costCenter, "800")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.amount").value(800))
                .andExpect(jsonPath("$.purpose").value("出差调研（补充事由）"));
        AdvanceApplication revised = applicationDAO.findById(applicationId);
        assertEquals(2, revised.getProposals().size());
        assertEquals(1, sizeOf(approvalService.approvalsOf(revised)));

        // 4. 重提 → 重新占用预算并建立第二个审批流程；批准后形成 800 元放款安排
        mockMvc.perform(post(BASE + "/" + applicationId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("pending"));
        assertAmount("99200", available(costCenter));
        AdvanceApplication resubmitted = applicationDAO.findById(applicationId);
        assertEquals(2, sizeOf(approvalService.approvalsOf(resubmitted)));
        long secondApprovalId = approvalIdOf(resubmitted);
        mockMvc.perform(post(APPROVAL_BASE + "/" + secondApprovalId + "/approve")
                        .session(approver)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"同意重提申请\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.outcome").value("APPROVED"));
        FundArrangement arrangement = arrangementDAO.findBySource(applicationId, APPLICATION_SOURCE);
        assertNotNull(arrangement);
        assertAmount("800", arrangement.getAmount().getAmount());
    }

    // 预算不足与超单笔额度均在提交阶段阻断：材料不冻结、不进入审批、不产生占用（V5）。
    @Test
    void blocksSubmissionWhenBudgetOrQuotaExceeded() throws Exception {
        // 1. 准备：部门可用预算仅 500 元，员工单笔上限 1 万
        String costCenter = "CC-ADV-3";
        MockHttpSession applicant = sessionOf(newClaimant("A1003", "张三", "6222-A1003"));
        newApprover("A2003", "李四", "6222-A2003");
        seedFixtures("A1003", costCenter, "500");
        dutyDAO.assign(DutyCode.financeApproval, "A2003");
        dutyDAO.assign(DutyCode.cashier, "A2003");
        long applicationId = createDraft(applicant, "出差调研", costCenter, "1000");

        // 2. 申请 1000 超过可用预算 → 提交被拒，仍为草稿、无审批、预算不变（V5 4.a–4.b）
        mockMvc.perform(post(BASE + "/" + applicationId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"));
        mockMvc.perform(get(BASE + "/" + applicationId).session(applicant))
                .andExpect(jsonPath("$.status").value("draft"));
        assertAmount("500", available(costCenter));
        assertEquals(0, sizeOf(approvalService.approvalsOf(applicationDAO.findById(applicationId))));

        // 3. 金额超过单笔额度 → 提交被拒；改为预算内金额后可提交
        mockMvc.perform(put(BASE + "/" + applicationId)
                        .session(applicant)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(material("出差调研", costCenter, "20000")))
                .andExpect(status().isOk());
        mockMvc.perform(post(BASE + "/" + applicationId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(put(BASE + "/" + applicationId)
                        .session(applicant)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(material("出差调研", costCenter, "300")))
                .andExpect(status().isOk());
        mockMvc.perform(post(BASE + "/" + applicationId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("pending"));
        assertAmount("200", available(costCenter));
    }

    // 财务审批职责未指定 → 提交整体失败，不占预算、不留无待办的待审批；指定后可提交（V4、WF-R3）。
    @Test
    void blocksSubmissionUntilFinanceApproverAssigned() throws Exception {
        // 1. 准备：求职责未指定，员工已具备额度、预算与收款账户
        String costCenter = "CC-ADV-4";
        MockHttpSession applicant = sessionOf(newClaimant("A1004", "张三", "6222-A1004"));
        newApprover("A2004", "李四", "6222-A2004");
        seedFixtures("A1004", costCenter, "100000");
        long applicationId = createDraft(applicant, "出差调研", costCenter, "1000");

        // 2. 提交 → 被拒绝，仍为草稿、预算未占用、未建立审批
        mockMvc.perform(post(BASE + "/" + applicationId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("流程职责尚未指定")));
        mockMvc.perform(get(BASE + "/" + applicationId).session(applicant))
                .andExpect(jsonPath("$.status").value("draft"));
        assertAmount("100000", available(costCenter));
        assertEquals(0, sizeOf(approvalService.approvalsOf(applicationDAO.findById(applicationId))));

        // 3. 指定财务审批人后重试 → 提交成功、预算占用、待办归属指定审批人
        dutyDAO.assign(DutyCode.financeApproval, "A2004");
        dutyDAO.assign(DutyCode.cashier, "A2004");
        mockMvc.perform(post(BASE + "/" + applicationId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("pending"));
        assertAmount("99000", available(costCenter));
        long approvalId = approvalIdOf(applicationDAO.findById(applicationId));
        String approverTasks = mockMvc.perform(get(TASKS).session(sessionOf(accountDAO.findByAccountId("A2004"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("advanceApproval"))
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get(TASKS + "/" + TaskJson.taskId(approverTasks, "advanceApproval"))
                        .session(sessionOf(accountDAO.findByAccountId("A2004"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("advanceApproval"))
                .andExpect(jsonPath("$.objectId").value(approvalId));
    }

    // 必填与收款账户缺失在保存阶段拒绝；未绑定员工的账号不能申请（V7、REV-AC-11）。
    @Test
    void rejectsIncompleteMaterialAndMissingReceivingAccount() throws Exception {
        // 1. 缺少公务事由、费用归属或金额 → 400，不建立申请
        MockHttpSession session = sessionOf(newClaimant("A1005", "吴十", "6222-A1005"));
        mockMvc.perform(post(BASE)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(material("  ", "CC-X", "1000")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("PURPOSE_REQUIRED"));
        mockMvc.perform(post(BASE)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(material("出差调研", "", "1000")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("COST_CENTER_REQUIRED"));
        mockMvc.perform(post(BASE)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"出差调研\",\"costCenter\":\"CC-X\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("AMOUNT_REQUIRED"));

        // 2. 员工档案缺收款账户 → 保存被领域规则拒绝，不建立申请（V7、REV-EXP-19）
        MockHttpSession withoutAccount = sessionOf(newClaimant("A1006", "郑十一", null));
        mockMvc.perform(post(BASE)
                        .session(withoutAccount)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(material("出差调研", "CC-X", "1000")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"));

        // 3. 纯管理账号（无员工流程身份）→ 列表与建档均拒绝
        String accountId = "advance-admin-only";
        Account account = newAccount(accountId);
        catalogService.bootstrapExpenseClaimant(accountId);
        mockMvc.perform(get(BASE).session(sessionOf(account)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("EMPLOYEE_IDENTITY_REQUIRED"));
        mockMvc.perform(post(BASE)
                        .session(sessionOf(account))
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(material("出差调研", "CC-X", "1000")))
                .andExpect(status().isForbidden());
    }

    // 他人代办按不存在处理，且列表中互不可见；本人可作废草稿且作废后不可再提交（V2、V10）。
    @Test
    void enforcesSelfServiceAndAbandonsDraftOnly() throws Exception {
        // 1. 员工甲保存草稿
        MockHttpSession owner = sessionOf(newClaimant("A1007", "孙八", "6222-A1007"));
        long applicationId = createDraft(owner, "本人备用金申请", "CC-ADV-7", "1000");

        // 2. 员工乙访问、修改、提交甲的申请 → 按不存在处理（V10）
        MockHttpSession other = sessionOf(newClaimant("A1008", "周九", "6222-A1008"));
        mockMvc.perform(get(BASE + "/" + applicationId).session(other))
                .andExpect(status().isNotFound());
        mockMvc.perform(put(BASE + "/" + applicationId)
                        .session(other)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(material("代办修改", "CC-ADV-7", "1000")))
                .andExpect(status().isNotFound());
        mockMvc.perform(post(BASE + "/" + applicationId + "/submit")
                        .session(other)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isNotFound());
        mockMvc.perform(get(BASE).session(other))
                .andExpect(jsonPath("$.total").value(0));

        // 3. 本人作废草稿 → 留痕放弃，不可再提交（V2）
        mockMvc.perform(post(BASE + "/" + applicationId + "/abandon")
                        .session(owner)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"行程取消\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("abandoned"))
                .andExpect(jsonPath("$.statusLabel").value("已作废"));
        mockMvc.perform(post(BASE + "/" + applicationId + "/submit")
                        .session(owner)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isBadRequest());
    }

    // 审批只归职责指定的员工：其他审批角色账号看不到也办不了该待办（REV-ORG-08）。
    @Test
    void onlyAssignedApproverSeesAndHandlesPendingApproval() throws Exception {
        // 1. 准备：申请人提交，财务审批指定给 A2010
        String costCenter = "CC-ADV-8";
        MockHttpSession applicant = sessionOf(newClaimant("A1009", "张三", "6222-A1009"));
        newApprover("A2010", "李四", "6222-A2010");
        MockHttpSession bystander = sessionOf(newApprover("A2011", "王五", "6222-A2011"));
        seedFixtures("A1009", costCenter, "100000");
        dutyDAO.assign(DutyCode.financeApproval, "A2010");
        dutyDAO.assign(DutyCode.cashier, "A2010");
        long applicationId = createAndSubmit(applicant, "出差调研", costCenter, "1000");
        long approvalId = approvalIdOf(applicationDAO.findById(applicationId));

        // 2. 未承担该职责的审批角色账号：任务清单里没有这条审批任务，直接办理按不存在处理
        mockMvc.perform(get(TASKS).session(bystander))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.taskType == 'advanceApproval')]").isEmpty());
        mockMvc.perform(post(APPROVAL_BASE + "/" + approvalId + "/approve")
                        .session(bystander)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"越权批准\"}"))
                .andExpect(status().isNotFound());
        mockMvc.perform(get(TASKS).session(sessionOf(accountDAO.findByAccountId("A2010"))))
                .andExpect(jsonPath("$.items[?(@.taskType == 'advanceApproval')].taskId").isNotEmpty());

        // 3. 缺少审批意见 → 400；指定审批人填写意见后批准成功
        MockHttpSession assigned = sessionOf(accountDAO.findByAccountId("A2010"));
        mockMvc.perform(post(APPROVAL_BASE + "/" + approvalId + "/approve")
                        .session(assigned)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"  \"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("COMMENT_REQUIRED"));
        mockMvc.perform(post(APPROVAL_BASE + "/" + approvalId + "/approve")
                        .session(assigned)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"同意\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.outcome").value("APPROVED"));
    }

    // 统一任务清单的员工侧取数（UC-01-01 步骤 1、REV-EXP-53）：草稿待提交出现在员工名下的任务里，
    // 提交后销办；清单只给任务壳，事由、金额与状态在详情里，材料仍在申请页维护。
    @Test
    void listsAdvanceDraftInEmployeeTodoUntilSubmitted() throws Exception {
        // 1. 准备申请人并保存草稿
        String costCenter = "CC-TODO-1";
        MockHttpSession applicant = sessionOf(newClaimant("A1101", "张三", "6222-A1101"));
        seedFixtures("A1101", costCenter, "100000");
        long applicationId = createDraft(applicant, "出差调研", costCenter, "1000");

        // 2. 员工任务清单出现「备用金申请待提交」任务；详情指向申请并给出草稿事实
        String tasks = mockMvc.perform(get(TASKS).session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("advanceDraft"))
                .andExpect(jsonPath("$.items[0].status").value("processing"))
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get(TASKS + "/" + TaskJson.taskId(tasks, "advanceDraft")).session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("advanceApplication"))
                .andExpect(jsonPath("$.objectId").value(applicationId))
                .andExpect(jsonPath("$.detail.status").value("draft"))
                .andExpect(jsonPath("$.detail.statusLabel").value("草稿"))
                .andExpect(jsonPath("$.detail.amount").value(1000));

        // 3. 提交后草稿任务销办 → 员工清单为空（提交要求「财务审批」职责已指定）
        newApprover("A2100", "李四", "6222-A2100");
        dutyDAO.assign(DutyCode.financeApproval, "A2100");
        mockMvc.perform(post(BASE + "/" + applicationId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk());
        mockMvc.perform(get(TASKS).session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());
    }

    // 员工建档（自动开通同工号账号并绑定流程身份）+ 报销经办角色 + 已完成首改
    private Account newClaimant(String employeeId, String name, String accountNo) {
        Account account = newEmployee(employeeId, name, accountNo);
        catalogService.bootstrapExpenseClaimant(employeeId);
        return account;
    }

    private Account newApprover(String employeeId, String name, String accountNo) {
        Account account = newEmployee(employeeId, name, accountNo);
        catalogService.bootstrapExpenseApprover(employeeId);
        return account;
    }

    private Account newCashier(String employeeId, String name, String accountNo) {
        Account account = newEmployee(employeeId, name, accountNo);
        catalogService.bootstrapCashier(employeeId);
        return account;
    }

    private Account newEmployee(String employeeId, String name, String accountNo) {
        employeeService.createEmployee(employeeId, name, accountNo, accountNo == null ? null : name);
        Account account = accountDAO.findByAccountId(employeeId);
        assertNotNull(account);
        assertTrue(account.getAccountability() != null);
        account.resetToTemporaryPassword(TEMP_PASSWORD);
        account.changeOwnPassword(TEMP_PASSWORD, FINAL_PASSWORD);
        return account;
    }

    private Account newAccount(String accountId) {
        Account account = accountDAO.create(accountId);
        account.resetToTemporaryPassword(TEMP_PASSWORD);
        account.changeOwnPassword(TEMP_PASSWORD, FINAL_PASSWORD);
        return account;
    }

    // Q5 桩口径：单笔上限 1 万、未核销 3 笔且合计 3 万；部门预算由参数给定
    private void seedFixtures(String employeeId, String costCenter, String budget) {
        costCenterDAO.create(costCenter, costCenter + "-测试中心");
        costCenterAssignmentDAO.grant(employeeId, costCenter);
        quotaDAO.create(employeeId, "CNY", money(new BigDecimal("10000")), 3, money(new BigDecimal("30000")));
        budgetDAO.create(costCenter, "CNY", money(new BigDecimal(budget)));
    }

    private long createDraft(MockHttpSession session, String purpose, String costCenter, String amount)
            throws Exception {
        MvcResult created = mockMvc.perform(post(BASE)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(material(purpose, costCenter, amount)))
                .andExpect(status().isOk())
                .andReturn();
        return idOf(created);
    }

    private long createAndSubmit(MockHttpSession session, String purpose, String costCenter, String amount)
            throws Exception {
        long applicationId = createDraft(session, purpose, costCenter, amount);
        mockMvc.perform(post(BASE + "/" + applicationId + "/submit")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("pending"));
        return applicationId;
    }

    private long approvalIdOf(ExpenseApplication application) {
        ExpenseApplicationApproval approval = approvalService.approvalOf(application.getCurrentProposal());
        assertNotNull(approval);
        return approval.getId();
    }

    private BigDecimal available(String costCenter) {
        return budgetDAO.budgetFor(costCenter, "CNY").getAvailable().getAmount();
    }

    private void assertAmount(String expected, BigDecimal actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual));
    }

    private int sizeOf(Iterable<?> iterable) {
        int size = 0;
        for (Object ignored : iterable) {
            size++;
        }
        return size;
    }

    private long idOf(MvcResult result) throws Exception {
        return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
    }

    private String material(String purpose, String costCenter, String amount) {
        return "{\"purpose\":\"" + purpose + "\",\"costCenter\":\"" + costCenter + "\",\"amount\":" + amount + "}";
    }

    private Money money(BigDecimal amount) {
        Money money = new Money();
        money.setAmount(amount);
        money.setCurrency("CNY");
        return money;
    }

    private MockHttpSession sessionOf(Account account) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(AuthInterceptor.SESSION_ACCOUNT_ID, account.getAccountId());
        return session;
    }
}
