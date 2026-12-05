package rmb.app.authorder;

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
import rmb.domain.authorder.ExpenseApplicationApprovalService;
import rmb.domain.expenseaccount.ExpenseCurrentAccount;
import rmb.domain.expenseaccount.ExpenseCurrentAccountDAO;
import rmb.domain.external.BudgetFixtureDAO;
import rmb.domain.external.EmployeeCostCenterAssignmentFixtureDAO;
import rmb.domain.external.QuotaRuleFixtureDAO;
import rmb.domain.fundexecution.BankStatementImportService;
import rmb.domain.fundexecution.BankStatementRow;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.DutyAssignmentDAO;
import rmb.domain.organization.EmployeeService;

// 备用金结清入口（步骤 12，UC-01-03 主流程、V1 与 V3 的入口条件）：
// 经真实拦截器与权限门禁走 MockMvc，覆盖本人退款发起、财务代发起与本人声明分离、
// 匹配成立后登记退款使余额归零并经济结清、结清后不再允许发起收付。
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem:rmb-app-advance-settlement;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.dev.seed=false"
})
@Transactional
class AdvanceSettlementControllerTest {

    private static final String CSRF_HEADER = "X-Requested-With";
    private static final String CSRF_VALUE = "XMLHttpRequest";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";
    private static final String APPLICATION_BASE = "/api/authorder/advance-applications";
    private static final String APPROVAL_BASE = "/api/authorder/advance-approvals";
    private static final String SETTLEMENT_BASE = "/api/authorder/advance-settlements";
    private static final String ARRANGEMENT_BASE = "/api/fundexecution/arrangements";
    private static final String MATCH_BASE = "/api/fundexecution/matches";
    private static final String TASKS = "/api/tasks";
    private static final String APPLICATION_SOURCE = "rmb.domain.authorder.AdvanceApplication";
    private static final String COMPANY_ACCOUNT = "COMPANY-SETTLE";
    private static final String COST_CENTER = "CC-SETTLE";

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
    private ExpenseCurrentAccountDAO accountDAO;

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

    // 主流程：放款后员工发起退款 → 本人声明已办理 → 出纳匹配 → 余额归零、经济结清。
    @Test
    void initiatesDeclaresAndSettlesRefundAfterMatch() throws Exception {
        // 1. 准备并用完整链路形成 1000 元已放款借款（UC-01-01 步骤 1–10）
        MockHttpSession applicant = sessionOf(newClaimant("S1001", "张三", "6222-S1001"));
        MockHttpSession approver = sessionOf(newApprover("S2001", "李四"));
        MockHttpSession cashier = sessionOf(newCashier("S3001", "王五"));
        seedFixtures("S1001");
        dutyDAO.assign(DutyCode.financeApproval, "S2001");
        dutyDAO.assign(DutyCode.cashier, "S3001");
        long applicationId = createDisbursedAdvance(applicant, approver, cashier, "6222-S1001", "1000");

        // 2. 结清清单：本人可见，余额方向为员工欠公司，可发起退款但尚无退款安排
        mockMvc.perform(get(SETTLEMENT_BASE).session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].applicationId").value(applicationId))
                .andExpect(jsonPath("$.items[0].applicantEmployeeId").value("S1001"))
                .andExpect(jsonPath("$.items[0].balance").value(1000))
                .andExpect(jsonPath("$.items[0].direction").value("refund"))
                .andExpect(jsonPath("$.items[0].status").value("disbursed"))
                .andExpect(jsonPath("$.items[0].canInitiateRefund").value(true))
                .andExpect(jsonPath("$.items[0].canDeclareRefund").value(false));
        mockMvc.perform(get(SETTLEMENT_BASE + "/options").session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.companyAccountNo").isNotEmpty());

        // 3. 步骤 1–3：发起结清 → 按余额形成退款安排；重复发起拒绝，既有安排不变
        mockMvc.perform(post(SETTLEMENT_BASE + "/" + applicationId + "/refund")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.refundAmount").value(1000))
                .andExpect(jsonPath("$.refundStatus").value("pending"))
                .andExpect(jsonPath("$.canInitiateRefund").value(false))
                .andExpect(jsonPath("$.canDeclareRefund").value(true));
        mockMvc.perform(post(SETTLEMENT_BASE + "/" + applicationId + "/refund")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("REFUND_ARRANGEMENT_EXISTS"));
        assertNotNull(arrangementDAO.findRefundBySource(applicationId, APPLICATION_SOURCE));

        // 3.a 退款任务：退款安排成立即出现在借款人名下的任务里，金额在详情里（REV-EXP-56）
        String refundTasks = mockMvc.perform(get(TASKS).session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("advanceRefund"))
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get(TASKS + "/" + TaskJson.taskId(refundTasks, "advanceRefund")).session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("advanceSettlement"))
                .andExpect(jsonPath("$.objectId").value(applicationId))
                .andExpect(jsonPath("$.detail.applicantEmployeeId").value("S1001"))
                .andExpect(jsonPath("$.detail.refundAmount").value(1000));
        // 出纳待办理只覆盖付款方向：退款不进出纳的付款办理任务
        mockMvc.perform(get(TASKS).session(cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.taskType == 'arrangementPending')]").isEmpty());

        // 4. 步骤 5：本人声明「已办理」；重复声明拒绝
        mockMvc.perform(post(SETTLEMENT_BASE + "/" + applicationId + "/declare")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.refundStatus").value("declared"))
                .andExpect(jsonPath("$.refundDeclaredBy").value("张三"))
                .andExpect(jsonPath("$.canDeclareRefund").value(false));
        // 声明后借款人退款任务结束，出纳出现待匹配
        mockMvc.perform(get(TASKS).session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.taskType == 'advanceRefund')]").isEmpty());
        mockMvc.perform(post(SETTLEMENT_BASE + "/" + applicationId + "/declare")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("REFUND_ARRANGEMENT_DECLARED"));

        // 5. 步骤 6–8：出纳匹配退款流水 → 系统登记退款、余额归零、借款经济结清
        FundArrangement refund = arrangementDAO.findRefundBySource(applicationId, APPLICATION_SOURCE);
        assertNotNull(refund);
        assertEquals("6222-S1001", refund.getCounterpartyAccount());
        importStatement("B-S1001-REFUND", "6222-S1001", FundDirection.refund, "1000");
        mockMvc.perform(post(MATCH_BASE + "/auto")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + refund.getId() + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.netAmount").value(1000));
        AdvanceApplication application = applicationDAO.findById(applicationId);
        assertTrue(Boolean.TRUE.equals(application.isEconomicallySettled()));
        ExpenseCurrentAccount account = accountDAO.findByApplication(applicationId, APPLICATION_SOURCE);
        assertEquals(0, account.getBalance().getAmount().compareTo(BigDecimal.ZERO));
        mockMvc.perform(get(SETTLEMENT_BASE).session(applicant))
                .andExpect(jsonPath("$.items[0].status").value("settled"))
                .andExpect(jsonPath("$.items[0].balance").value(0));

        // 6. 结清后再次发起或声明 → 拒绝，余额与安排事实不变
        mockMvc.perform(post(SETTLEMENT_BASE + "/" + applicationId + "/refund")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("REFUND_ARRANGEMENT_EXISTS"));
        mockMvc.perform(post(SETTLEMENT_BASE + "/" + applicationId + "/declare")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("REFUND_ARRANGEMENT_DECLARED"));
        assertEquals(0, account.getBalance().getAmount().compareTo(BigDecimal.ZERO));
    }

    // 权限与范围：本人只见本人借款；财务可代发起但退款声明仍须借款员工本人办理。
    @Test
    void scopesListAndKeepsDeclarationWithBorrower() throws Exception {
        // 1. 准备两位员工与一笔已放款借款
        MockHttpSession borrower = sessionOf(newClaimant("S1011", "张三", "6222-S1011"));
        MockHttpSession other = sessionOf(newClaimant("S1012", "赵六", "6222-S1012"));
        MockHttpSession approver = sessionOf(newApprover("S2011", "李四"));
        MockHttpSession cashier = sessionOf(newCashier("S3011", "王五"));
        seedFixtures("S1011");
        seedFixtures("S1012");
        dutyDAO.assign(DutyCode.financeApproval, "S2011");
        dutyDAO.assign(DutyCode.cashier, "S3011");
        long applicationId = createDisbursedAdvance(borrower, approver, cashier, "6222-S1011", "800");

        // 2. 他人清单不含该借款，代发起按「不存在」处理，不暴露存在性
        mockMvc.perform(get(SETTLEMENT_BASE).session(other))
                .andExpect(jsonPath("$.total").value(0));
        mockMvc.perform(post(SETTLEMENT_BASE + "/" + applicationId + "/refund")
                        .session(other)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("APPLICATION_NOT_FOUND"));

        // 3. 财务持有代发起权限：清单可见全部借款，并可代借款人发起退款
        mockMvc.perform(get(SETTLEMENT_BASE).session(approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].owner").value(false));
        mockMvc.perform(post(SETTLEMENT_BASE + "/" + applicationId + "/refund")
                        .session(approver)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.refundStatus").value("pending"))
                .andExpect(jsonPath("$.canDeclareRefund").value(false));
        // 代发起也把退款任务交给借款员工本人：财务名下没有，借款人有一条（REV-EXP-56）
        String borrowerTasks = mockMvc.perform(get(TASKS).session(borrower))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("advanceRefund"))
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get(TASKS + "/" + TaskJson.taskId(borrowerTasks, "advanceRefund")).session(borrower))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("advanceSettlement"))
                .andExpect(jsonPath("$.objectId").value(applicationId))
                .andExpect(jsonPath("$.detail.refundAmount").value(800));
        mockMvc.perform(get(TASKS).session(approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.taskType == 'advanceRefund')]").isEmpty());

        // 4. 财务不代声明；借款员工本人声明后进入待匹配
        mockMvc.perform(post(SETTLEMENT_BASE + "/" + applicationId + "/declare")
                        .session(approver)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("REFUND_DECLARATION_BY_OWNER_ONLY"));
        mockMvc.perform(post(SETTLEMENT_BASE + "/" + applicationId + "/declare")
                        .session(borrower)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.refundStatus").value("declared"));
    }

    // 出纳不代声明退款：资金办理页的声明入口对退款安排拒绝，安排仍待办理（UC-01-03 步骤 5 声明归借款员工本人）。
    @Test
    void cashierCannotDeclareRefundArrangementViaFundExecution() throws Exception {
        // 1. 准备一笔已放款借款并由本人发起退款，形成待办理退款安排
        MockHttpSession borrower = sessionOf(newClaimant("S1021", "张三", "6222-S1021"));
        MockHttpSession approver = sessionOf(newApprover("S2021", "李四"));
        MockHttpSession cashier = sessionOf(newCashier("S3021", "王五"));
        seedFixtures("S1021");
        dutyDAO.assign(DutyCode.financeApproval, "S2021");
        dutyDAO.assign(DutyCode.cashier, "S3021");
        long applicationId = createDisbursedAdvance(borrower, approver, cashier, "6222-S1021", "500");
        mockMvc.perform(post(SETTLEMENT_BASE + "/" + applicationId + "/refund")
                        .session(borrower)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk());
        FundArrangement refund = arrangementDAO.findRefundBySource(applicationId, APPLICATION_SOURCE);
        assertNotNull(refund);
        assertTrue(Boolean.TRUE.equals(refund.isPending()));
        // 发起后本人名下出现退款任务
        String borrowerTasks = mockMvc.perform(get(TASKS).session(borrower))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("advanceRefund"))
                .andReturn().getResponse().getContentAsString();
        assertTrue(TaskJson.taskId(borrowerTasks, "advanceRefund") > 0);

        // 2. 出纳的付款办理任务不含退款安排（退款声明归本人，经结清页办理）
        mockMvc.perform(get(TASKS).session(cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.taskType == 'arrangementPending')]").isEmpty());

        // 3. 出纳经资金办理页声明退款 → 应被拒绝，安排保持待办理、未登记声明人
        mockMvc.perform(post(ARRANGEMENT_BASE + "/" + refund.getId() + "/declare")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("REFUND_DECLARATION_BY_OWNER_ONLY"));
        assertTrue(Boolean.TRUE.equals(refund.isPending()));
        assertEquals(null, refund.getDeclaredBy());

        // 4. 借款员工本人经结清页声明 → 成功进入待匹配，出纳的待匹配任务可见
        mockMvc.perform(post(SETTLEMENT_BASE + "/" + applicationId + "/declare")
                        .session(borrower)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.refundStatus").value("declared"));
        String cashierTasks = mockMvc.perform(get(TASKS).session(cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("arrangementMatching"))
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get(TASKS + "/" + TaskJson.taskId(cashierTasks, "arrangementMatching")).session(cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("fundArrangement"))
                .andExpect(jsonPath("$.detail.fundDirection").value("refund"));
    }

    // 放款链路：申请 → 审批 → 出纳声明 → 流水匹配 → 登记欠款（UC-01-01 步骤 1–10）
    private long createDisbursedAdvance(MockHttpSession applicant, MockHttpSession approver,
            MockHttpSession cashier, String accountNo, String amount) throws Exception {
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

        FundArrangement disbursement = arrangementDAO.findBySource(applicationId, APPLICATION_SOURCE);
        mockMvc.perform(post(ARRANGEMENT_BASE + "/" + disbursement.getId() + "/declare")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk());
        importStatement("B-DISBURSE-" + applicationId, accountNo, FundDirection.payment, amount);
        mockMvc.perform(post(MATCH_BASE + "/auto")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + disbursement.getId() + "}"))
                .andExpect(status().isOk());
        assertTrue(Boolean.TRUE.equals(application.isDisbursed()));
        return applicationId;
    }

    private void importStatement(String bankRef, String counterpartyAccount, FundDirection direction,
            String amount) {
        BankStatementRow row = new BankStatementRow();
        row.setBankRef(bankRef);
        row.setCounterpartyAccount(counterpartyAccount);
        row.setCounterpartyName("对方户名");
        row.setFundDirection(direction);
        row.setAmount(money(amount));
        row.setOccurredAt(new Date());
        row.setRawContent(bankRef);
        importService.importRows("settlement.xls", COMPANY_ACCOUNT, "王五", new Date(), List.of(row));
    }

    private Account newClaimant(String employeeId, String name, String accountNo) {
        Account account = newEmployee(employeeId, name, accountNo);
        catalogService.bootstrapExpenseClaimant(employeeId);
        return account;
    }

    private Account newApprover(String employeeId, String name) {
        Account account = newEmployee(employeeId, name, null);
        catalogService.bootstrapExpenseApprover(employeeId);
        return account;
    }

    private Account newCashier(String employeeId, String name) {
        Account account = newEmployee(employeeId, name, null);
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

    private void seedFixtures(String employeeId) {
        // 成本中心由授权桩按需补登；额度按员工各建一份，预算全归属共用一份
        costCenterAssignmentDAO.grant(employeeId, COST_CENTER);
        quotaDAO.create(employeeId, "CNY", money("10000"), 3, money("30000"));
        if (budgetDAO.budgetFor(COST_CENTER, "CNY") == null) {
            budgetDAO.create(COST_CENTER, "CNY", money("100000"));
        }
    }

    private Money money(String amount) {
        Money money = new Money();
        money.setAmount(new BigDecimal(amount));
        money.setCurrency("CNY");
        return money;
    }
}
