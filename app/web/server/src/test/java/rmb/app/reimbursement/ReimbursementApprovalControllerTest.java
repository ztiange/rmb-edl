package rmb.app.reimbursement;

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

import edu.fudan.langlab.domain.workflow.Activity;
import edu.fudan.mylang.pf.IObjectFactory;

import rmb.app.web.auth.AuthInterceptor;
import rmb.app.web.task.TaskJson;
import rmb.domain.Money;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.expenseaccount.ExpenseCurrentAccount;
import rmb.domain.expenseaccount.ExpenseCurrentAccountDAO;
import rmb.domain.external.BudgetFixtureDAO;
import rmb.domain.external.EmployeeCostCenterAssignmentFixtureDAO;
import rmb.domain.external.QuotaRuleFixtureDAO;
import rmb.domain.external.TaxVerifyFixtureDAO;
import rmb.domain.fundexecution.BankStatementDAO;
import rmb.domain.fundexecution.BankStatementImportService;
import rmb.domain.fundexecution.BankStatementRow;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.DutyAssignmentDAO;
import rmb.domain.organization.EmployeeService;
import rmb.domain.reimbursement.ReimbursementApproval;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.ReimbursementOrderDAO;

// 报销审批与直报补付闭环（步骤 11，UC-02-02 步骤 5–12、REV-EXP-47）：
// 提交启动系统审批、按「财务审批」职责只呈现本人待办、意见必填、无权限不可访问；
// 批准即认账并形成补付安排，出纳声明＋流水匹配后系统登记本张报销结清。
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem:rmb-app-reimbursement-approval;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.dev.seed=false"
})
@Transactional
class ReimbursementApprovalControllerTest {

    private static final String CSRF_HEADER = "X-Requested-With";
    private static final String CSRF_VALUE = "XMLHttpRequest";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";
    private static final String FILING_BASE = "/api/reimbursement/direct-filings";
    private static final String ENTRY_BASE = "/api/reimbursement/entries";
    private static final String INVOICE_BASE = "/api/reimbursement/invoices";
    private static final String APPROVAL_BASE = "/api/reimbursement/approvals";
    private static final String ARRANGEMENT_BASE = "/api/fundexecution/arrangements";
    private static final String MATCH_BASE = "/api/fundexecution/matches";
    private static final String TASKS = "/api/tasks";
    private static final String REIMBURSEMENT_SOURCE = "rmb.domain.reimbursement.ReimbursementOrder";
    private static final String COMPANY_NAME = "示例公司";
    private static final String COMPANY_TAXPAYER_NO = "91310000TEST";
    private static final String COMPANY_ACCOUNT = "COMPANY-REB-APPROVAL";
    private static final String COST_CENTER = "CC-REB-APPROVAL";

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
    private TaxVerifyFixtureDAO taxVerifyDAO;

    @Autowired
    private EmployeeCostCenterAssignmentFixtureDAO costCenterAssignmentDAO;

    @Autowired
    private QuotaRuleFixtureDAO quotaDAO;

    @Autowired
    private BudgetFixtureDAO budgetDAO;

    @Autowired
    private ReimbursementOrderDAO orderDAO;

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private ExpenseCurrentAccountDAO accountDAO;

    @Autowired
    private FundArrangementDAO arrangementDAO;

    @Autowired
    private BankStatementImportService statementImportService;

    @Autowired
    private BankStatementDAO statementDAO;

    @BeforeEach
    void setUpMockMvc() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    // 审批工作台与直报补付主流程：提交 → 待办 → 意见必填 → 批准认账 → 声明匹配 → 本张结清（步骤 5–12、V8）。
    @Test
    void approvesFilingThenSettlesSupplementAfterMatch() throws Exception {
        // 1. 准备填报人、报销审批人与出纳；职责指定财务审批由审批人承担
        MockHttpSession claimant = sessionOf(newClaimant("R4001", "填报人", "6222-R4001"));
        MockHttpSession approver = sessionOf(newApprover("R4002", "审批人"));
        MockHttpSession cashier = sessionOf(newCashier("R4003", "出纳"));
        dutyDAO.assign(DutyCode.financeApproval, "R4002");
        dutyDAO.assign(DutyCode.cashier, "R4002");

        // 2. 整单填报并提交 → 报销单待审批，产生待办
        long filingId = createAndSubmitFiling(claimant, "800");

        // 3. 填报人名下没有审批任务，也读不到审批人的任务详情；审批人名下只有这一条，详情给出审批事实
        mockMvc.perform(get(TASKS).session(claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.taskType == 'reimbursementApproval')]").isEmpty());
        String approverTasks = mockMvc.perform(get(TASKS).session(approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("reimbursementApproval"))
                .andReturn().getResponse().getContentAsString();
        long approvalTaskId = TaskJson.taskId(approverTasks, "reimbursementApproval");
        mockMvc.perform(get(TASKS + "/" + approvalTaskId).session(claimant))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("TASK_NOT_FOUND"));
        MvcResult pending = mockMvc.perform(get(TASKS + "/" + approvalTaskId).session(approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("reimbursementApproval"))
                .andExpect(jsonPath("$.detail.filingId").value(filingId))
                .andExpect(jsonPath("$.detail.roundNo").value(1))
                .andExpect(jsonPath("$.detail.dutyCode").value("financeApproval"))
                .andExpect(jsonPath("$.detail.outcome").value("PENDING"))
                .andReturn();
        long approvalId = ((Number) JsonPath.read(pending.getResponse().getContentAsString(), "$.objectId"))
                .longValue();

        // 4. 批准意见必填：空意见拒绝；填写后批准 → 公司认账并形成以报销单为来源的补付安排
        mockMvc.perform(post(APPROVAL_BASE + "/" + approvalId + "/approve")
                        .session(approver)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"  \"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("COMMENT_REQUIRED"));
        mockMvc.perform(post(APPROVAL_BASE + "/" + approvalId + "/approve")
                        .session(approver)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"同意报销\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.outcome").value("APPROVED"));
        // 审批任务销办；审批人同时承担出纳职责，名下只剩认账形成的付款办理任务
        mockMvc.perform(get(TASKS).session(approver))
                .andExpect(jsonPath("$.items[?(@.taskType == 'reimbursementApproval')]").isEmpty());

        ReimbursementOrder order = orderDAO.findById(filingId);
        assertTrue(Boolean.TRUE.equals(order.isEffective()));
        ExpenseCurrentAccount employeeAccount = accountDAO.findByApplication(
                order.getSourceApplication().getId(), order.getSourceApplication().getSource());
        assertNotNull(employeeAccount);
        assertEquals(0, employeeAccount.getBalance().getAmount().compareTo(new BigDecimal("-800")));
        FundArrangement supplement = arrangementDAO.findBySource(filingId, REIMBURSEMENT_SOURCE);
        assertNotNull(supplement);

        // 5. 已出结论的审批不再呈现为待办，也不能重复批准
        mockMvc.perform(post(APPROVAL_BASE + "/" + approvalId + "/approve")
                        .session(approver)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"再次批准\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("APPROVAL_NOT_FOUND"));

        // 6. 出纳声明已办理并导入等额出账流水 → 自动匹配成立，系统登记补付并使本张报销结清（步骤 10–12）
        mockMvc.perform(post(ARRANGEMENT_BASE + "/" + supplement.getId() + "/declare")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk());
        importStatement("B-R4001-SUPPLEMENT", "6222-R4001", "800");
        mockMvc.perform(post(MATCH_BASE + "/auto")
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"arrangementId\":" + supplement.getId() + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.netAmount").value(800));
        assertTrue(Boolean.TRUE.equals(order.isSettled()));
        assertEquals(0, employeeAccount.getBalance().getAmount().compareTo(BigDecimal.ZERO));
    }

    // 驳回：回同一报销单草稿并保留占用；修改后重提产生新轮次的待办（步骤 5、V3）。
    @Test
    void rejectsFilingToDraftAndReopensNextRound() throws Exception {
        // 1. 提交后由审批人驳回 → 报销单回草稿，待办消失
        MockHttpSession claimant = sessionOf(newClaimant("R4011", "填报人", "6222-R4011"));
        MockHttpSession approver = sessionOf(newApprover("R4012", "审批人"));
        dutyDAO.assign(DutyCode.financeApproval, "R4012");
        dutyDAO.assign(DutyCode.cashier, "R4012");
        long filingId = createAndSubmitFiling(claimant, "500");
        ReimbursementOrder order = orderDAO.findById(filingId);
        long approvalId = approvalIdOf(approver);
        mockMvc.perform(post(APPROVAL_BASE + "/" + approvalId + "/reject")
                        .session(approver)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"补充事由\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.outcome").value("REJECTED"));
        assertTrue(Boolean.TRUE.equals(order.isDraft()));
        assertEquals("补充事由", order.getRejectReason());
        mockMvc.perform(get(TASKS).session(approver)).andExpect(jsonPath("$.items").isEmpty());

        // 2. 修改后重提 → 同一报销单轮次 2，产生新的审批任务
        mockMvc.perform(post(FILING_BASE + "/" + filingId + "/submit")
                        .session(claimant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roundNo").value(2));
        String nextTasks = mockMvc.perform(get(TASKS).session(approver))
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("reimbursementApproval"))
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get(TASKS + "/" + TaskJson.taskId(nextTasks, "reimbursementApproval")).session(approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.detail.roundNo").value(2));
    }

    // 任务归属快照：提交后改派「财务审批」职责，在办任务仍归原责任人，继任者看不到也办不了（UC-11-05 V1、WF-R6）。
    @Test
    void reassigningDutyDoesNotMoveInFlightTask() throws Exception {
        // 1. 准备填报人、原审批人与继任审批人；职责先指定给原审批人
        MockHttpSession claimant = sessionOf(newClaimant("R4021", "填报人", "6222-R4021"));
        MockHttpSession original = sessionOf(newApprover("R4022", "原审批人"));
        MockHttpSession successor = sessionOf(newApprover("R4023", "继任审批人"));
        dutyDAO.assign(DutyCode.financeApproval, "R4022");
        dutyDAO.assign(DutyCode.cashier, "R4022");
        createAndSubmitFiling(claimant, "600");
        long approvalId = approvalIdOf(original);

        // 2. 改派职责给继任者：只影响之后的解析，不移动已在办任务
        dutyDAO.assign(DutyCode.financeApproval, "R4023");
        dutyDAO.assign(DutyCode.cashier, "R4023");

        // 3. 继任者名下无此在办任务，办理按不存在处理
        mockMvc.perform(get(TASKS).session(successor))
                .andExpect(jsonPath("$.items[?(@.taskType == 'reimbursementApproval')]").isEmpty());
        mockMvc.perform(post(APPROVAL_BASE + "/" + approvalId + "/approve")
                        .session(successor)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"继任者尝试办理\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("APPROVAL_NOT_FOUND"));

        // 4. 原责任人仍持有该任务（含声明的动作）并可批准
        String originalTasks = mockMvc.perform(get(TASKS).session(original))
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("reimbursementApproval"))
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get(TASKS + "/" + TaskJson.taskId(originalTasks, "reimbursementApproval"))
                        .session(original))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.detail.actions[0].action").value("approve"))
                .andExpect(jsonPath("$.detail.actions[1].action").value("reject"));
        mockMvc.perform(post(APPROVAL_BASE + "/" + approvalId + "/approve")
                        .session(original)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"原责任人批准\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.outcome").value("APPROVED"));

        // 5. 重新加载审批活动，确认留下的是执行请求中登录的员工快照。
        Long executorId = accessAccountDAO.findByAccountId("R4022").getAccountability().getId();
        objectFactory.getHibernateSession().flush();
        objectFactory.getHibernateSession().clear();
        Activity activity = objectFactory.get(ReimbursementApproval.class, approvalId).getActivities().stream()
                .filter(entry -> "原责任人批准".equals(entry.getComment()))
                .findFirst()
                .orElseThrow();
        assertEquals(executorId, activity.getExecuterRef().getId());
        assertEquals("rmb.domain.organization.Employee", activity.getExecuterRef().getSource());
        assertEquals("原审批人", activity.getExecuterRef().getDisplayName());
        assertNull(activity.getExecuter());
    }

    // 任务归属与权限分离：职责落到没有业务角色的员工名下时，清单照常列出任务，详情只说明卡在哪
    @Test
    void listsTaskWithoutHandlingPermissionAndExplainsBlockedDetail() throws Exception {
        // 1. 准备填报人与一名没有任何业务角色的员工；财务审批职责指定给后者
        MockHttpSession claimant = sessionOf(newClaimant("R4031", "填报人", "6222-R4031"));
        MockHttpSession unprivileged = sessionOf(newEmployee("R4032", "无权限员工", null));
        dutyDAO.assign(DutyCode.financeApproval, "R4032");
        createAndSubmitFiling(claimant, "500");

        // 2. 任务按职责快照落到该员工名下，清单照常列出任务壳
        String tasks = mockMvc.perform(get(TASKS).session(unprivileged))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("reimbursementApproval"))
                .andReturn().getResponse().getContentAsString();

        // 3. 详情不给业务事实与可办动作，只说明无办理权限；任务壳事实仍在
        mockMvc.perform(get(TASKS + "/" + TaskJson.taskId(tasks, "reimbursementApproval")).session(unprivileged))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.task.taskType").value("reimbursementApproval"))
                .andExpect(jsonPath("$.objectType").doesNotExist())
                .andExpect(jsonPath("$.detail").doesNotExist())
                .andExpect(jsonPath("$.blockedReason").value("无办理权限（reimbursement.approveFiling）"));
    }

    private long createAndSubmitFiling(MockHttpSession claimant, String amount) throws Exception {
        MvcResult created = mockMvc.perform(post(FILING_BASE)
                        .session(claimant)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"直报住宿\",\"costCenter\":\"" + COST_CENTER + "\"}"))
                .andExpect(status().isOk())
                .andReturn();
        long filingId = idOf(created);

        MvcResult entry = mockMvc.perform(post(ENTRY_BASE)
                        .session(claimant)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"filingId\":" + filingId
                                + ",\"occurredAt\":\"2026-11-20T10:00:00.000+00:00\",\"amount\":" + amount
                                + ",\"scene\":\"差旅\",\"expenseType\":\"住宿\",\"paymentMethod\":\"支付宝\"}"))
                .andExpect(status().isOk())
                .andReturn();
        long entryId = idOf(entry);

        taxVerifyDAO.create("R-INV-" + amount, true);
        MvcResult invoice = mockMvc.perform(post(INVOICE_BASE)
                        .session(claimant)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"invoiceNo\":\"R-INV-" + amount + "\",\"invoiceCode\":\"0443\","
                                + "\"issuedAt\":\"2026-11-20T10:00:00.000+00:00\",\"faceAmount\":" + amount + ","
                                + "\"faceCurrency\":\"CNY\",\"buyerName\":\"" + COMPANY_NAME + "\","
                                + "\"buyerTaxpayerNo\":\"" + COMPANY_TAXPAYER_NO + "\"}"))
                .andExpect(status().isOk())
                .andReturn();
        long invoiceId = idOf(invoice);

        mockMvc.perform(post(FILING_BASE + "/" + filingId + "/evidences/" + invoiceId + "/select")
                        .session(claimant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk());
        mockMvc.perform(put(FILING_BASE + "/" + filingId)
                        .session(claimant)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"直报住宿\",\"costCenter\":\"" + COST_CENTER + "\",\"lines\":[{\"entryId\":"
                                + entryId + ",\"pairedInvoiceIds\":[" + invoiceId + "],\"reimburseAmount\":" + amount + "}]}"))
                .andExpect(status().isOk());
        mockMvc.perform(post(FILING_BASE + "/" + filingId + "/submit")
                        .session(claimant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("submitted"));
        return filingId;
    }

    // 任务清单 → taskId → 任务详情：审批单 id 在详情的 objectId 上
    private long approvalIdOf(MockHttpSession approver) throws Exception {
        String tasks = mockMvc.perform(get(TASKS).session(approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andReturn().getResponse().getContentAsString();
        MvcResult detail = mockMvc.perform(
                        get(TASKS + "/" + TaskJson.taskId(tasks, "reimbursementApproval")).session(approver))
                .andExpect(status().isOk())
                .andReturn();
        return ((Number) JsonPath.read(detail.getResponse().getContentAsString(), "$.objectId")).longValue();
    }

    private void importStatement(String bankRef, String counterpartyAccount, String amount) {
        BankStatementRow row = new BankStatementRow();
        row.setBankRef(bankRef);
        row.setCounterpartyAccount(counterpartyAccount);
        row.setCounterpartyName("填报人");
        row.setFundDirection(FundDirection.payment);
        row.setAmount(money(amount));
        row.setOccurredAt(new Date());
        row.setRawContent(bankRef);
        statementImportService.importRows("approval.xls", COMPANY_ACCOUNT, "出纳", new Date(), List.of(row));
    }

    private long idOf(MvcResult result) throws Exception {
        return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
    }

    private Account newClaimant(String employeeId, String name, String accountNo) {
        Account account = newEmployee(employeeId, name, accountNo);
        catalogService.bootstrapExpenseClaimant(employeeId);
        costCenterAssignmentDAO.grant(employeeId, COST_CENTER);
        quotaDAO.create(employeeId, "CNY", money("10000"), 3, money("30000"));
        budgetDAO.create(COST_CENTER, "CNY", money("100000"));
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

    private Money money(String amount) {
        Money money = new Money();
        money.setAmount(new BigDecimal(amount));
        money.setCurrency("CNY");
        return money;
    }
}
