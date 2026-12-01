package rmb.app.reimbursement;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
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

import rmb.app.web.auth.AuthInterceptor;
import rmb.domain.Money;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationApprovalService;
import rmb.domain.authorder.ExpenseApplicationDAO;
import rmb.domain.evidence.Invoice;
import rmb.domain.evidence.InvoiceDAO;
import rmb.domain.expenseaccount.ExpenseCurrentAccount;
import rmb.domain.expenseaccount.ExpenseCurrentAccountDAO;
import rmb.domain.external.BudgetFixtureDAO;
import rmb.domain.external.EmployeeCostCenterAssignmentFixtureDAO;
import rmb.domain.external.QuotaRuleFixtureDAO;
import rmb.domain.external.TaxVerifyFixtureDAO;
import rmb.domain.fundexecution.BankStatementImportService;
import rmb.domain.fundexecution.BankStatementRow;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.DutyAssignmentDAO;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.organization.EmployeeService;
import rmb.domain.reimbursement.ReimbursementApprovalService;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.ReimbursementOrderDAO;

// 备用金填报应用端点（步骤 10，UC-02-02 步骤 1–4、V2、V11、V16）：
// 经真实拦截器与权限门禁走 MockMvc，验证引用已放款申请整单填报、事由与收款沿申请定格、
// 缺票门禁失败回草稿、驳回后同单重提、作废终态不影响原借款、本人办理约束与分次报销余额。
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem:rmb-app-advance-filing;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.dev.seed=false"
})
@Transactional
class AdvanceFilingControllerTest {

    private static final String CSRF_HEADER = "X-Requested-With";
    private static final String CSRF_VALUE = "XMLHttpRequest";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";
    private static final String BASE = "/api/reimbursement/advance-filings";
    private static final String APPLICATION_BASE = "/api/authorder/advance-applications";
    private static final String APPROVAL_BASE = "/api/authorder/advance-approvals";
    private static final String ARRANGEMENT_BASE = "/api/fundexecution/arrangements";
    private static final String MATCH_BASE = "/api/fundexecution/matches";
    private static final String ENTRIES = "/api/reimbursement/entries";
    private static final String INVOICES = "/api/reimbursement/invoices";
    private static final String APPLICATION_SOURCE = "rmb.domain.authorder.ExpenseApplication";
    private static final String EMPLOYEE_SOURCE = "rmb.domain.organization.Employee";
    private static final String COMPANY_ACCOUNT = "COMPANY-ADV-FILE";
    private static final String COST_CENTER = "CC-ADV-FILE";
    private static final String COMPANY_NAME = "示例公司";
    private static final String COMPANY_TAXPAYER_NO = "91310000TEST";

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
    private EmployeeDAO employeeDAO;

    @Autowired
    private DutyAssignmentDAO dutyDAO;

    @Autowired
    private ExpenseApplicationDAO applicationDAO;

    @Autowired
    private ExpenseApplicationApprovalService applicationApprovalService;

    @Autowired
    private ReimbursementApprovalService approvalService;

    @Autowired
    private ReimbursementOrderDAO orderDAO;

    @Autowired
    private InvoiceDAO invoiceDAO;

    @Autowired
    private ExpenseCurrentAccountDAO accountDAO;

    @Autowired
    private FundArrangementDAO arrangementDAO;

    @Autowired
    private BankStatementImportService importService;

    @Autowired
    private EmployeeCostCenterAssignmentFixtureDAO costCenterAssignmentDAO;

    @Autowired
    private QuotaRuleFixtureDAO quotaDAO;

    @Autowired
    private BudgetFixtureDAO budgetDAO;

    @Autowired
    private TaxVerifyFixtureDAO taxVerifyDAO;

    @BeforeEach
    void setUpMockMvc() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    // 主流程：已放款申请 → 新建填报 → 登记消费收票 → 整单保存 → 提交（步骤 1–4）。
    // 事由、归属与收款账户沿申请定格；提交不另建申请、不开户，往来账户仍为放款时那一户。
    @Test
    void filesAgainstDisbursedApplicationWithFrozenMaterial() throws Exception {
        // 1. 准备并形成 1000 元已放款借款
        MockHttpSession applicant = sessionOf(newClaimant("A1001", "张三", "6222-A1001"));
        MockHttpSession approver = sessionOf(newApprover("A2001", "李四"));
        MockHttpSession cashier = sessionOf(newCashier("A3001", "王五"));
        seedFixtures("A1001");
        dutyDAO.assign(DutyCode.financeApproval, "A2001");
        dutyDAO.assign(DutyCode.cashier, "A2001");
        long applicationId = createDisbursedAdvance(applicant, approver, cashier, "6222-A1001", "1000");

        // 2. 前置信息：可关联申请含该借款，余额 1000，收款账户沿申请
        mockMvc.perform(get(BASE + "/options").session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.applications.length()").value(1))
                .andExpect(jsonPath("$.applications[0].id").value(applicationId))
                .andExpect(jsonPath("$.applications[0].balance").value(1000))
                .andExpect(jsonPath("$.applications[0].receivingAccountNo").value("6222-A1001"));

        // 3. 新建填报草稿：引用申请，事由与收款沿申请定格
        long filingId = createFiling(applicant, applicationId);
        mockMvc.perform(get(BASE + "/" + filingId).session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.purpose").value("出差调研"))
                .andExpect(jsonPath("$.costCenter").value(COST_CENTER))
                .andExpect(jsonPath("$.receivingAccountNo").value("6222-A1001"))
                .andExpect(jsonPath("$.sourceApplicationId").value(applicationId));

        // 4. 登记消费 600、收票准入，整单保存明细
        long entryId = createEntry(applicant, filingId, "600", "2026-11-20T10:00:00.000+00:00");
        long invoiceId = receiveInvoice(applicant, "A-INV-001", "600");
        selectEvidence(applicant, filingId, invoiceId);
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(saveBody(entryId, invoiceId, "600")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.lineCount").value(1))
                .andExpect(jsonPath("$.reimburseTotal").value(600));

        // 5. 提交 → 待审批；不另建申请、不开户，借款余额仍为 1000（认账发生在审批后）
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("submitted"))
                .andExpect(jsonPath("$.roundNo").value(1))
                .andExpect(jsonPath("$.sourceApplicationId").value(applicationId));
        assertEquals(1, sizeOf(accountDAO.accountsOfEmployee(employeeIdOf("A1001"), EMPLOYEE_SOURCE)));
        ExpenseCurrentAccount account = accountDAO.findByApplication(applicationId, APPLICATION_SOURCE);
        assertEquals(0, account.getBalance().getAmount().compareTo(new BigDecimal("1000")));
    }

    // UC-02-02 §7.1：备用金填报与直报同口径维护选入、配对、解除和移出关系。
    @Test
    void selectsPairsUnpairsAndRemovesEvidenceForAdvanceFiling() throws Exception {
        // 1. 准备已放款备用金并建立填报
        MockHttpSession applicant = sessionOf(newClaimant("A1020", "张三", "6222-A1020"));
        MockHttpSession approver = sessionOf(newApprover("A2020", "李四"));
        MockHttpSession cashier = sessionOf(newCashier("A3020", "王五"));
        seedFixtures("A1020");
        dutyDAO.assign(DutyCode.financeApproval, "A2020");
        dutyDAO.assign(DutyCode.cashier, "A2020");
        long applicationId = createDisbursedAdvance(applicant, approver, cashier, "6222-A1020", "1000");
        long filingId = createFiling(applicant, applicationId);
        long entryId = createEntry(applicant, filingId, "100", "2026-11-20T10:00:00.000+00:00");
        long invoiceId = receiveInvoice(applicant, "A-EVIDENCE-001", "100");

        // 2. 显式选入并保存一条未配票明细；选入关系保留
        selectEvidence(applicant, filingId, invoiceId);
        MvcResult saved = mockMvc.perform(put(BASE + "/" + filingId)
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"lines\":[{\"entryId\":" + entryId
                                + ",\"pairedInvoiceIds\":[],\"reimburseAmount\":100}]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.selectedInvoices[0].id").value(invoiceId))
                .andExpect(jsonPath("$.unpairedInvoices[0].id").value(invoiceId))
                .andReturn();
        long lineId = ((Number) JsonPath.read(
                saved.getResponse().getContentAsString(), "$.lines[0].id")).longValue();

        // 3. 配对、解除后仍占用本单，移出时自动解除并释放
        mockMvc.perform(post(BASE + "/" + filingId + "/evidences/" + invoiceId + "/pair/" + lineId)
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.unpairedInvoices").isEmpty())
                .andExpect(jsonPath("$.lines[0].invoices[0].id").value(invoiceId));
        mockMvc.perform(post(BASE + "/" + filingId + "/evidences/" + invoiceId + "/unpair/" + lineId)
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.selectedInvoices[0].id").value(invoiceId))
                .andExpect(jsonPath("$.unpairedInvoices[0].id").value(invoiceId))
                .andExpect(jsonPath("$.lines[0].invoices").isEmpty());
        mockMvc.perform(post(BASE + "/" + filingId + "/evidences/" + invoiceId + "/pair/" + lineId)
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk());
        mockMvc.perform(delete(BASE + "/" + filingId + "/evidences/" + invoiceId)
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.selectedInvoices").isEmpty())
                .andExpect(jsonPath("$.unpairedInvoices").isEmpty())
                .andExpect(jsonPath("$.lineCount").value(1))
                .andExpect(jsonPath("$.lines[0].invoices").isEmpty());
        mockMvc.perform(get(INVOICES).session(applicant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.id == " + invoiceId + ")].occupied")
                        .value(org.hamcrest.Matchers.contains(false)));
    }

    // 分次报销（§7）：认账 600 后余额 400，报销单结清但借款未经济结清，仍可继续填报。
    @Test
    void partialReimbursementLeavesLoanOpenForFurtherFiling() throws Exception {
        // 1. 形成 1000 元借款并提交一张 600 元报销单
        MockHttpSession applicant = sessionOf(newClaimant("A1011", "张三", "6222-A1011"));
        MockHttpSession approver = sessionOf(newApprover("A2011", "李四"));
        MockHttpSession cashier = sessionOf(newCashier("A3011", "王五"));
        seedFixtures("A1011");
        dutyDAO.assign(DutyCode.financeApproval, "A2011");
        dutyDAO.assign(DutyCode.cashier, "A2011");
        long applicationId = createDisbursedAdvance(applicant, approver, cashier, "6222-A1011", "1000");
        long filingId = createFiling(applicant, applicationId);
        long entryId = createEntry(applicant, filingId, "600", "2026-11-20T10:00:00.000+00:00");
        long invoiceId = receiveInvoice(applicant, "A-INV-011", "600");
        selectEvidence(applicant, filingId, invoiceId);
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(saveBody(entryId, invoiceId, "600")))
                .andExpect(status().isOk());
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk());

        // 2. 审批通过 → 认账冲减借款，余额 400，报销单结清，借款未经济结清
        ReimbursementOrder order = orderDAO.findById(filingId);
        approvalService.pendingApprovalOf(order).pendingApproval_approve("同意报销");
        assertTrue(Boolean.TRUE.equals(order.isSettled()));
        ExpenseCurrentAccount account = accountDAO.findByApplication(applicationId, APPLICATION_SOURCE);
        assertEquals(0, account.getBalance().getAmount().compareTo(new BigDecimal("400")));
        ExpenseApplication application = applicationDAO.findById(applicationId);
        assertTrue(Boolean.TRUE.equals(application.getEffectiveProposal().getAdvanceForm().isDisbursed()));
        assertTrue(!Boolean.TRUE.equals(application.getEffectiveProposal().getAdvanceForm().isEconomicallySettled()));

        // 3. 前置信息仍含该借款，余额提示 400，可另起一张填报
        mockMvc.perform(get(BASE + "/options").session(applicant))
                .andExpect(jsonPath("$.applications.length()").value(1))
                .andExpect(jsonPath("$.applications[0].balance").value(400));
        long secondFilingId = createFiling(applicant, applicationId);
        mockMvc.perform(get(BASE + "/" + secondFilingId).session(applicant))
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.sourceApplicationId").value(applicationId));
    }

    // V16：缺票阻断提交且整体不生效，补齐票据后同一草稿重提成功。
    @Test
    void blocksSubmitUntilInvoiceIsComplete() throws Exception {
        // 1. 草稿保存一条暂缺票据的明细
        MockHttpSession applicant = sessionOf(newClaimant("A1002", "张三", "6222-A1002"));
        MockHttpSession approver = sessionOf(newApprover("A2002", "李四"));
        MockHttpSession cashier = sessionOf(newCashier("A3002", "王五"));
        seedFixtures("A1002");
        dutyDAO.assign(DutyCode.financeApproval, "A2002");
        dutyDAO.assign(DutyCode.cashier, "A2002");
        long applicationId = createDisbursedAdvance(applicant, approver, cashier, "6222-A1002", "1000");
        long filingId = createFiling(applicant, applicationId);
        long entryId = createEntry(applicant, filingId, "128", "2026-11-20T10:00:00.000+00:00");
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"lines\":[{\"entryId\":" + entryId + ",\"pairedInvoiceIds\":[],\"reimburseAmount\":128}]}"))
                .andExpect(status().isOk());

        // 2. 尝试提交 → 缺票门禁拒绝；草稿与占用保留，借款余额不变
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"));
        mockMvc.perform(get(BASE + "/" + filingId).session(applicant))
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.lineCount").value(1));

        // 3. 补票并重存后提交 → 成功
        long invoiceId = receiveInvoice(applicant, "A-INV-002", "128");
        selectEvidence(applicant, filingId, invoiceId);
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(saveBody(entryId, invoiceId, "128")))
                .andExpect(status().isOk());
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("submitted"));
    }

    // 驳回后同单重提：保留明细与占用，轮次递增，仍引用同一申请、不重复开户。
    @Test
    void revisesRejectedFilingOnSameApplication() throws Exception {
        // 1. 提交后由审批侧驳回
        MockHttpSession applicant = sessionOf(newClaimant("A1003", "张三", "6222-A1003"));
        MockHttpSession approver = sessionOf(newApprover("A2003", "李四"));
        MockHttpSession cashier = sessionOf(newCashier("A3003", "王五"));
        seedFixtures("A1003");
        dutyDAO.assign(DutyCode.financeApproval, "A2003");
        dutyDAO.assign(DutyCode.cashier, "A2003");
        long applicationId = createDisbursedAdvance(applicant, approver, cashier, "6222-A1003", "1000");
        long filingId = createFiling(applicant, applicationId);
        long entryId = createEntry(applicant, filingId, "600", "2026-11-20T10:00:00.000+00:00");
        long invoiceId = receiveInvoice(applicant, "A-INV-003", "600");
        selectEvidence(applicant, filingId, invoiceId);
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(saveBody(entryId, invoiceId, "600")))
                .andExpect(status().isOk());
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk());
        ReimbursementOrder order = orderDAO.findById(filingId);
        approvalService.pendingApprovalOf(order).pendingApproval_reject("补充材料");

        // 2. 详情呈现驳回结论；重存明细后重提 → 同一申请、轮次 2、账户仍为一户
        mockMvc.perform(get(BASE + "/" + filingId).session(applicant))
                .andExpect(jsonPath("$.status").value("rejected"))
                .andExpect(jsonPath("$.rejectReason").value("补充材料"));
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(saveBody(entryId, invoiceId, "600")))
                .andExpect(status().isOk());
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("submitted"))
                .andExpect(jsonPath("$.roundNo").value(2))
                .andExpect(jsonPath("$.sourceApplicationId").value(applicationId));
        assertEquals(1, sizeOf(accountDAO.accountsOfEmployee(employeeIdOf("A1003"), EMPLOYEE_SOURCE)));
    }

    // V2 与本人办理：他人按不存在处理；本人作废后释放占用，原借款与往来不受影响。
    @Test
    void enforcesSelfServiceAndAbandonsWithoutTouchingLoan() throws Exception {
        // 1. 甲形成借款并建立填报占用一笔消费；乙访问与操作全部按不存在处理
        MockHttpSession owner = sessionOf(newClaimant("A1004", "甲", "6222-A1004"));
        MockHttpSession other = sessionOf(newClaimant("A1005", "乙", "6222-A1005"));
        MockHttpSession approver = sessionOf(newApprover("A2004", "李四"));
        MockHttpSession cashier = sessionOf(newCashier("A3004", "王五"));
        seedFixtures("A1004");
        seedFixtures("A1005");
        dutyDAO.assign(DutyCode.financeApproval, "A2004");
        dutyDAO.assign(DutyCode.cashier, "A2004");
        long applicationId = createDisbursedAdvance(owner, approver, cashier, "6222-A1004", "1000");
        long filingId = createFiling(owner, applicationId);
        long entryId = createEntry(owner, filingId, "100", "2026-11-20T10:00:00.000+00:00");
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(owner)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"lines\":[{\"entryId\":" + entryId + ",\"pairedInvoiceIds\":[],\"reimburseAmount\":100}]}"))
                .andExpect(status().isOk());
        mockMvc.perform(get(BASE + "/" + filingId).session(other)).andExpect(status().isNotFound());
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(other)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isNotFound());
        mockMvc.perform(get(BASE).session(other)).andExpect(jsonPath("$.total").value(0));
        // 乙不得引用甲的借款建立填报
        mockMvc.perform(post(BASE)
                        .session(other)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"applicationId\":" + applicationId + "}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("APPLICATION_NOT_FOUND"));

        // 2. 本人作废草稿 → 终态，提交被拒绝；原借款余额与放款状态不变
        mockMvc.perform(post(BASE + "/" + filingId + "/abandon")
                        .session(owner)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"行程取消\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("abandoned"))
                .andExpect(jsonPath("$.statusLabel").value("已作废"));
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(owner)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("FILING_NOT_DRAFT"));
        ExpenseCurrentAccount account = accountDAO.findByApplication(applicationId, APPLICATION_SOURCE);
        assertEquals(0, account.getBalance().getAmount().compareTo(new BigDecimal("1000")));
        ExpenseApplication application = applicationDAO.findById(applicationId);
        assertTrue(Boolean.TRUE.equals(application.getEffectiveProposal().getAdvanceForm().isDisbursed()));
        assertTrue(!Boolean.TRUE.equals(application.getEffectiveProposal().getAdvanceForm().isEconomicallySettled()));
    }

    // 关联资格（§7）：未放款的备用金申请不出现在可关联清单，引用它建立填报被领域门禁拒绝。
    @Test
    void excludesUndisbursedApplicationFromOptions() throws Exception {
        // 1. 甲有一笔已放款借款与一笔仅草稿的申请
        MockHttpSession applicant = sessionOf(newClaimant("A1006", "张三", "6222-A1006"));
        MockHttpSession approver = sessionOf(newApprover("A2006", "李四"));
        MockHttpSession cashier = sessionOf(newCashier("A3006", "王五"));
        seedFixtures("A1006");
        dutyDAO.assign(DutyCode.financeApproval, "A2006");
        dutyDAO.assign(DutyCode.cashier, "A2006");
        long disbursedId = createDisbursedAdvance(applicant, approver, cashier, "6222-A1006", "1000");
        long draftId = createDraftAdvance(applicant, "500");

        // 2. 可关联清单只含已放款借款
        mockMvc.perform(get(BASE + "/options").session(applicant))
                .andExpect(jsonPath("$.applications.length()").value(1))
                .andExpect(jsonPath("$.applications[0].id").value(disbursedId));

        // 3. 引用未放款申请建立填报 → 领域门禁拒绝
        mockMvc.perform(post(BASE)
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"applicationId\":" + draftId + "}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"));
    }

    private long createFiling(MockHttpSession session, long applicationId) throws Exception {
        MvcResult created = mockMvc.perform(post(BASE)
                        .session(session)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"applicationId\":" + applicationId + "}"))
                .andExpect(status().isOk())
                .andReturn();
        return idOf(created);
    }

    private long createDraftAdvance(MockHttpSession session, String amount) throws Exception {
        MvcResult created = mockMvc.perform(post(APPLICATION_BASE)
                        .session(session)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"出差调研\",\"costCenter\":\"" + COST_CENTER + "\",\"amount\":" + amount + "}"))
                .andExpect(status().isOk())
                .andReturn();
        return idOf(created);
    }

    // 放款链路：申请 → 审批 → 出纳声明 → 流水匹配 → 登记欠款（UC-01-01 步骤 1–10）
    private long createDisbursedAdvance(MockHttpSession applicant, MockHttpSession approver,
            MockHttpSession cashier, String accountNo, String amount) throws Exception {
        long applicationId = createDraftAdvance(applicant, amount);
        mockMvc.perform(post(APPLICATION_BASE + "/" + applicationId + "/submit")
                        .session(applicant)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("pending"));
        ExpenseApplication application = applicationDAO.findById(applicationId);
        long approvalId = applicationApprovalService.approvalOf(application.getCurrentProposal().getAdvanceForm()).getId();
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
        assertTrue(Boolean.TRUE.equals(application.getEffectiveProposal().getAdvanceForm().isDisbursed()));
        return applicationId;
    }

    private long createEntry(MockHttpSession session, long filingId, String amount, String occurredAt)
            throws Exception {
        MvcResult created = mockMvc.perform(post(ENTRIES)
                        .session(session)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"filingId\":" + filingId + ",\"occurredAt\":\"" + occurredAt
                                + "\",\"amount\":" + amount
                                + ",\"scene\":\"差旅\",\"expenseType\":\"交通\",\"paymentMethod\":\"支付宝\"}"))
                .andExpect(status().isOk())
                .andReturn();
        return idOf(created);
    }

    private long receiveInvoice(MockHttpSession session, String invoiceNo, String amount) throws Exception {
        taxVerifyDAO.create(invoiceNo, true);
        MvcResult created = mockMvc.perform(post(INVOICES)
                        .session(session)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(invoiceBody(invoiceNo, amount)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("admitted"))
                .andReturn();
        long invoiceId = idOf(created);
        Invoice stored = invoiceDAO.findById(invoiceId);
        assertEquals(invoiceNo, stored.getInvoiceNo());
        return invoiceId;
    }

    private void selectEvidence(MockHttpSession session, long filingId, long invoiceId) throws Exception {
        mockMvc.perform(post(BASE + "/" + filingId + "/evidences/" + invoiceId + "/select")
                        .session(session)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk());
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
        importService.importRows("advance-filing.xls", COMPANY_ACCOUNT, "王五", new Date(), List.of(row));
    }

    private String invoiceBody(String invoiceNo, String amount) {
        return "{\"invoiceNo\":\"" + invoiceNo + "\",\"invoiceCode\":\"0443\","
                + "\"issuedAt\":\"2026-11-20T10:00:00.000+00:00\",\"faceAmount\":" + amount + ","
                + "\"faceCurrency\":\"CNY\",\"buyerName\":\"" + COMPANY_NAME + "\","
                + "\"buyerTaxpayerNo\":\"" + COMPANY_TAXPAYER_NO + "\"}";
    }

    private String saveBody(long entryId, long invoiceId, String amount) {
        return "{\"lines\":[{\"entryId\":" + entryId + ",\"pairedInvoiceIds\":[" + invoiceId
                + "],\"reimburseAmount\":" + amount + "}]}";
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
        costCenterAssignmentDAO.grant(employeeId, COST_CENTER);
        quotaDAO.create(employeeId, "CNY", money("10000"), 3, money("30000"));
        if (budgetDAO.budgetFor(COST_CENTER, "CNY") == null) {
            budgetDAO.create(COST_CENTER, "CNY", money("100000"));
        }
    }

    private Long employeeIdOf(String employeeId) {
        return employeeDAO.findByEmployeeId(employeeId).getId();
    }

    private long idOf(MvcResult result) throws Exception {
        return ((Number) JsonPath.read(result.getResponse().getContentAsString(), "$.id")).longValue();
    }

    private int sizeOf(Iterable<?> iterable) {
        int size = 0;
        for (Object ignored : iterable) {
            size++;
        }
        return size;
    }

    private Money money(String amount) {
        Money money = new Money();
        money.setAmount(new BigDecimal(amount));
        money.setCurrency("CNY");
        return money;
    }
}
