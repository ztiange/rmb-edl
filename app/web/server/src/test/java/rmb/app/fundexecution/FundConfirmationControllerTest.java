package rmb.app.fundexecution;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.util.Date;
import java.util.List;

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
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.authorder.AdvanceApplicationDAO;
import rmb.domain.authorder.DisbursementTransactionDAO;
import rmb.domain.authorder.ExpenseApplicationApprovalService;
import rmb.domain.expenseaccount.ExpenseCurrentAccount;
import rmb.domain.expenseaccount.ExpenseCurrentAccountDAO;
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
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.DutyAssignmentDAO;
import rmb.domain.organization.EmployeeService;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.ReimbursementOrderDAO;

// 执行确认与备用金放款闭合（步骤 7，UC-13-02 主流程、V1、V5、V7；UC-01-01 步骤 8–10、V9）：
// 经真实拦截器与权限门禁走 MockMvc，覆盖执行确认后登记放款与欠款、进入待核对、候选筛选、
// 自动 / 人工匹配、金额不一致保留待核对、解除匹配的权限与用途边界。
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem:rmb-app-confirmation;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        // 关闭开发种子：本类以自建员工、额度与预算作为初始事实
        "app.dev.seed=false"
})
@Transactional
class FundConfirmationControllerTest {

    private static final String CSRF_HEADER = "X-Requested-With";
    private static final String CSRF_VALUE = "XMLHttpRequest";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";
    private static final String APPLICATION_BASE = "/api/authorder/advance-applications";
    private static final String APPROVAL_BASE = "/api/authorder/advance-approvals";
    private static final String ARRANGEMENT_BASE = "/api/fundexecution/arrangements";
    private static final String MATCH_BASE = "/api/fundexecution/matches";
    private static final String TASKS = "/api/tasks";
    private static final String APPLICATION_SOURCE = "rmb.domain.authorder.AdvanceApplication";
    private static final String COMPANY_ACCOUNT = "COMPANY-CONFIRM";
    private static final String COST_CENTER = "CC-CONFIRM";

    @Autowired
    private WebApplicationContext webContext;

    private MockMvc mockMvc;

    @Autowired
    private AccountDAO accessAccountDAO;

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
    private BankStatementImportService importService;

    @Autowired
    private BankStatementDAO statementDAO;

    @Autowired
    private DisbursementTransactionDAO disbursementDAO;

    @Autowired
    private ReimbursementOrderDAO reimbursementOrderDAO;

    @Autowired
    private ExpenseCurrentAccountDAO accountDAO;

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

    // 主流程：执行确认后登记放款与员工欠款 → 进入待核对 → 候选筛选 → 自动匹配 → 解除边界（步骤 8–9）。
    @Test
    void declaresThenAutoMatchesAndRegistersDisbursement() throws Exception {
        // 1. 准备：申请人、审批人、出纳；额度与预算桩，财务审批职责指定
        MockHttpSession applicant = sessionOf(newClaimant("C1001", "张三", "6222-C1001"));
        MockHttpSession approver = sessionOf(newApprover("C2001", "李四", "6222-C2001"));
        MockHttpSession cashier = sessionOf(newCashier("C3001", "王五", "6222-C3001"));
        seedFixtures("C1001", "100000");
        dutyDAO.assign(DutyCode.financeApproval, "C2001");
        dutyDAO.assign(DutyCode.cashier, "C3001");

        // 2. 申请审批通过形成 1000 元待办理安排（UC-01-01 步骤 1–7）
        long applicationId = createApprovedApplication(applicant, approver, "1000");
        FundArrangement arrangement = arrangementDAO.findBySource(applicationId, APPLICATION_SOURCE);
        assertNotNull(arrangement);
        assertTrue(Boolean.TRUE.equals(arrangement.isPending()));

        // 3. 未获资金办理权限的申请人名下没有这条任务，声明也被拒绝
        mockMvc.perform(get(TASKS).session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.taskType == 'arrangementMatching')]").isEmpty());
        mockMvc.perform(post(ARRANGEMENT_BASE + "/" + arrangement.getId() + "/declare")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isForbidden());

        // 4. 出纳执行确认 → 付款办理任务销办、出现待匹配任务；系统随即登记放款与员工欠款（步骤 8–9、UC-13-02 §7.1）
        mockMvc.perform(post(ARRANGEMENT_BASE + "/" + arrangement.getId() + "/declare")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.declaredBy").value("王五"));
        String cashierTasks = mockMvc.perform(get(TASKS).session(cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.taskType == 'arrangementPending')]").isEmpty())
                .andExpect(jsonPath("$.items[?(@.taskType == 'arrangementMatching')].taskId").isNotEmpty())
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get(TASKS + "/" + TaskJson.taskId(cashierTasks, "arrangementMatching")).session(cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("fundArrangement"))
                .andExpect(jsonPath("$.detail.amount").value(1000))
                .andExpect(jsonPath("$.detail.fundDirection").value("payment"));
        AdvanceApplication application = applicationDAO.findById(applicationId);
        assertTrue(Boolean.TRUE.equals(application.isDisbursed()));
        assertNotNull(disbursementDAO.findByApplication(applicationId));
        ExpenseCurrentAccount account = accountDAO.findByApplication(applicationId, APPLICATION_SOURCE);
        assertNotNull(account);
        assertAmount("1000", account.getBalance().getAmount());
        // 放款成立后系统预建首张空白报销草稿（UC-01-01 步骤 10、REV-EXP-55）
        ReimbursementOrder prebuilt = reimbursementOrderDAO.activeOf(applicationId, APPLICATION_SOURCE);
        assertNotNull(prebuilt);
        assertTrue(Boolean.TRUE.equals(prebuilt.isDraft()));
        mockMvc.perform(get(APPLICATION_BASE + "/" + applicationId).session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("disbursed"));

        // 5. 已入库流水：同日同对方账号的出账 1000 是候选；异日同额与异账号同额不参与候选（步骤 2）
        importStatement("B-C1001-MATCH", "6222-C1001", FundDirection.payment, "1000", new Date());
        importStatement("B-C1001-OTHER-DAY", "6222-C1001", FundDirection.payment, "1000", daysAgo(1));
        importStatement("B-C1001-OTHER-ACCOUNT", "6222-OTHER", FundDirection.payment, "1000", new Date());
        mockMvc.perform(get(ARRANGEMENT_BASE + "/" + arrangement.getId() + "/candidates").session(cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].bankRef").value("B-C1001-MATCH"));

        // 6. 自动匹配成立 → 匹配组净额等于安排金额，安排标记已匹配（步骤 1–4）
        mockMvc.perform(post(MATCH_BASE + "/auto")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + arrangement.getId() + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.netAmount").value(1000))
                .andExpect(jsonPath("$.statements.length()").value(1))
                .andExpect(jsonPath("$.matchedBy").value("王五"));
        assertTrue(Boolean.TRUE.equals(arrangement.isMatched()));
        mockMvc.perform(get(TASKS).session(cashier))
                .andExpect(jsonPath("$.items[?(@.taskType == 'arrangementMatching')]").isEmpty());

        // 7. 流水核对不改变已登记的放款、往来余额与申请状态（REV-EXP-54）
        assertTrue(Boolean.TRUE.equals(application.isDisbursed()));
        assertAmount("1000", account.getBalance().getAmount());

        // 8. 付款匹配不作为收付登记依据：有解除权限即可整组解除，放款与余额不变（V7、§7.3）
        mockMvc.perform(get(MATCH_BASE + "/active").session(cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1));
        long matchId = matchIdOf(arrangement);
        mockMvc.perform(post(MATCH_BASE + "/" + matchId + "/release")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(matchId));
        assertTrue(Boolean.TRUE.equals(arrangement.isDeclared()));
        assertAmount("1000", account.getBalance().getAmount());
    }

    // 金额不一致不成立匹配（V5）；补付与反向退款流水可组合成净额匹配（§7.2）。
    @Test
    void rejectsMismatchedNetThenMatchesMixedDirections() throws Exception {
        // 1. 准备并形成 1000 元待匹配安排
        MockHttpSession applicant = sessionOf(newClaimant("C1002", "张三", "6222-C1002"));
        MockHttpSession approver = sessionOf(newApprover("C2002", "李四", "6222-C2002"));
        MockHttpSession cashier = sessionOf(newCashier("C3002", "王五", "6222-C3002"));
        seedFixtures("C1002", "100000");
        dutyDAO.assign(DutyCode.financeApproval, "C2002");
        dutyDAO.assign(DutyCode.cashier, "C3002");
        long applicationId = createApprovedApplication(applicant, approver, "1000");
        FundArrangement arrangement = arrangementDAO.findBySource(applicationId, APPLICATION_SOURCE);
        mockMvc.perform(post(ARRANGEMENT_BASE + "/" + arrangement.getId() + "/declare")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk());

        // 2. 只有出账 800：自动匹配无组合、人工匹配净额不符 → 均拒绝，安排保留待匹配（V5）
        long eightHundred = importStatement("B-C1002-800", "6222-C1002", FundDirection.payment, "800", new Date());
        mockMvc.perform(post(MATCH_BASE + "/auto")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + arrangement.getId() + "}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("AUTO_MATCH_NOT_FOUND"));
        mockMvc.perform(post(MATCH_BASE + "/manual")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + arrangement.getId() + ",\"statementIds\":[" + eightHundred + "]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("匹配净额必须等于安排金额")));
        mockMvc.perform(get(TASKS).session(cashier))
                .andExpect(jsonPath("$.items[?(@.taskType == 'arrangementMatching')].taskId").isNotEmpty());
        mockMvc.perform(get(MATCH_BASE + "/active").session(cashier))
                .andExpect(jsonPath("$.total").value(0));

        // 3. 补付出账 1500 与员工退款入账 500 组合：同向减反向净额 1000 → 自动匹配成立（§7.2、V9）
        importStatement("B-C1002-1500", "6222-C1002", FundDirection.payment, "1500", new Date());
        importStatement("B-C1002-500", "6222-C1002", FundDirection.refund, "500", new Date());
        mockMvc.perform(post(MATCH_BASE + "/auto")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + arrangement.getId() + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.netAmount").value(1000))
                .andExpect(jsonPath("$.statements.length()").value(2));
        mockMvc.perform(get(MATCH_BASE + "/active").session(cashier))
                .andExpect(jsonPath("$.total").value(1));
    }

    // 解除匹配（V7）：未用于收付登记的匹配可整组解除，安排恢复待匹配、流水可重新匹配。
    @Test
    void releasesUnusedMatchAndRestoresArrangement() throws Exception {
        // 1. 准备：一笔无消费方登记链路的 500 元付款安排，声明并由出纳人工匹配
        MockHttpSession cashier = sessionOf(newCashier("C3003", "王五", "6222-C3003"));
        dutyDAO.assign(DutyCode.cashier, "C3003");
        MockHttpSession applicant = sessionOf(newClaimant("C1003", "张三", "6222-C1003"));
        FundArrangement arrangement = arrangementDAO.create(FundSourceRef.of(9001L, "test.ConfirmationSource"),
                FundDirection.payment, "6222-RELEASE", money("500"), new Date());
        mockMvc.perform(post(ARRANGEMENT_BASE + "/" + arrangement.getId() + "/declare")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk());
        long statementId = importStatement("B-C1003-500", "6222-RELEASE", FundDirection.payment, "500", new Date());
        MvcResult matched = mockMvc.perform(post(MATCH_BASE + "/manual")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + arrangement.getId() + ",\"statementIds\":[" + statementId + "]}"))
                .andExpect(status().isOk())
                .andReturn();
        long matchId = ((Number) JsonPath.read(matched.getResponse().getContentAsString(), "$.id")).longValue();

        // 2. 无解除权限的账号：接口直接拒绝（§7.3 权限门禁）
        mockMvc.perform(post(MATCH_BASE + "/" + matchId + "/release")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isForbidden());

        // 3. 有权限且未被收付登记使用 → 整组解除，原匹配记录保留（§7.3 步骤 2–3）
        mockMvc.perform(post(MATCH_BASE + "/" + matchId + "/release")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(matchId));
        mockMvc.perform(get(MATCH_BASE + "/active").session(cashier))
                .andExpect(jsonPath("$.total").value(0));
        String cashierTasks = mockMvc.perform(get(TASKS).session(cashier))
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("arrangementMatching"))
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get(TASKS + "/" + TaskJson.taskId(cashierTasks, "arrangementMatching")).session(cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("fundArrangement"))
                .andExpect(jsonPath("$.objectId").value(arrangement.getId()));

        // 4. 解除后流水解除占用，安排可再次匹配（§7.1 解除后恢复）
        mockMvc.perform(post(MATCH_BASE + "/manual")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + arrangement.getId() + ",\"statementIds\":[" + statementId + "]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.netAmount").value(500));
        assertTrue(Boolean.TRUE.equals(arrangement.isMatched()));
    }

    // 申请审批通过形成待办理安排的测试前置（UC-01-01 步骤 1–7）
    private long createApprovedApplication(MockHttpSession applicant, MockHttpSession approver, String amount)
            throws Exception {
        MvcResult created = mockMvc.perform(post(APPLICATION_BASE)
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"出差调研\",\"costCenter\":\"" + COST_CENTER + "\",\"amount\":" + amount + "}"))
                .andExpect(status().isOk())
                .andReturn();
        long applicationId = ((Number) JsonPath.read(created.getResponse().getContentAsString(), "$.id")).longValue();
        mockMvc.perform(post(APPLICATION_BASE + "/" + applicationId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("pending"));
        AdvanceApplication application = applicationDAO.findById(applicationId);
        long approvalId = approvalService.approvalOf(application.getCurrentProposal()).getId();
        mockMvc.perform(post(APPROVAL_BASE + "/" + approvalId + "/approve")
                        .session(approver)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"同意备用金申请\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.outcome").value("APPROVED"));
        return applicationId;
    }

    private long importStatement(String bankRef, String counterpartyAccount, FundDirection direction, String amount,
            Date occurredAt) {
        BankStatementRow row = new BankStatementRow();
        row.setBankRef(bankRef);
        row.setCounterpartyAccount(counterpartyAccount);
        row.setCounterpartyName("对方户名");
        row.setFundDirection(direction);
        row.setAmount(money(amount));
        row.setOccurredAt(occurredAt);
        row.setRawContent(bankRef + "|" + amount);
        importService.importRows("confirm.xls", COMPANY_ACCOUNT, "王五", new Date(), List.of(row));
        return statementDAO.findByAccountAndBankRef(COMPANY_ACCOUNT, bankRef).getId();
    }

    private long matchIdOf(FundArrangement arrangement) {
        return arrangement.getMatchGroup().getId();
    }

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
        Account account = accessAccountDAO.findByAccountId(employeeId);
        assertNotNull(account);
        account.resetToTemporaryPassword(TEMP_PASSWORD);
        account.changeOwnPassword(TEMP_PASSWORD, FINAL_PASSWORD);
        return account;
    }

    private MockHttpSession sessionOf(Account account) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(AuthInterceptor.SESSION_ACCOUNT_ID, account.getAccountId());
        return session;
    }

    private void seedFixtures(String employeeId, String budget) {
        costCenterDAO.create(COST_CENTER, COST_CENTER + "-测试中心");
        costCenterAssignmentDAO.grant(employeeId, COST_CENTER);
        quotaDAO.create(employeeId, "CNY", money("10000"), 3, money("30000"));
        budgetDAO.create(COST_CENTER, "CNY", money(budget));
    }

    private Money money(String amount) {
        Money money = new Money();
        money.setAmount(new BigDecimal(amount));
        money.setCurrency("CNY");
        return money;
    }

    private Date daysAgo(int days) {
        return new Date(System.currentTimeMillis() - days * 24L * 60L * 60L * 1000L);
    }

    private void assertAmount(String expected, BigDecimal actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual));
    }
}
