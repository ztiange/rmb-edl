package rmb.app.reimbursement;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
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
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.evidence.Invoice;
import rmb.domain.evidence.InvoiceDAO;
import rmb.domain.expenseaccount.ExpenseCurrentAccount;
import rmb.domain.expenseaccount.ExpenseCurrentAccountDAO;
import rmb.domain.external.EmployeeCostCenterAssignmentFixtureDAO;
import rmb.domain.external.TaxVerifyFixtureDAO;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.DutyAssignmentDAO;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.organization.EmployeeService;
import rmb.domain.reimbursement.ReimbursementApprovalService;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.ReimbursementOrderDAO;

// 直报填报应用端点（步骤 10，UC-02-03 步骤 1–6、V1–V7、REV-EXP-45/46）：
// 经真实拦截器与权限门禁走 MockMvc，验证整单保存、一次提交同成败、门禁失败回草稿、
// 驳回后同申请修订重提、作废终态与本人办理约束。
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem:rmb-app-filing;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.dev.seed=false"
})
@Transactional
class ReimbursementFilingControllerTest {

    private static final String CSRF_HEADER = "X-Requested-With";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";
    private static final String BASE = "/api/reimbursement/direct-filings";
    private static final String ENTRIES = "/api/reimbursement/entries";
    private static final String INVOICES = "/api/reimbursement/invoices";
    private static final String TASKS = "/api/tasks";
    private static final String EMPLOYEE_SOURCE = "rmb.domain.organization.Employee";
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
    private EmployeeCostCenterAssignmentFixtureDAO costCenterAssignmentDAO;

    @Autowired
    private TaxVerifyFixtureDAO taxVerifyDAO;

    @Autowired
    private ReimbursementOrderDAO orderDAO;

    @Autowired
    private InvoiceDAO invoiceDAO;

    @Autowired
    private ExpenseCurrentAccountDAO accountDAO;

    @Autowired
    private DutyAssignmentDAO dutyDAO;

    @Autowired
    private ReimbursementApprovalService approvalService;

    @BeforeEach
    void setUpMockMvc() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
        // 提交即启动报销审批；按「财务审批」职责解析审批人（REV-EXP-47）
        employeeService.createEmployee("F9001", "报销审批人", null, null);
        dutyDAO.assign(DutyCode.financeApproval, "F9001");
        dutyDAO.assign(DutyCode.cashier, "F9001");
    }

    // 主流程：空草稿 → 登记消费 → 收票准入 → 整单保存 → 一次提交（步骤 1–6）。
    @Test
    void submitsWholeFilingAtomically() throws Exception {
        // 1. 准备员工与费用归属，创建直报填报草稿
        String costCenter = "CC-FILE-1";
        MockHttpSession session = sessionOf(newClaimant("F1001", "张三", "6222-F1001", costCenter));
        long filingId = createFiling(session, "直报住宿", costCenter);
        mockMvc.perform(get(BASE + "/" + filingId).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.receivingAccountNo").value("6222-F1001"))
                .andExpect(jsonPath("$.sourceApplicationId").doesNotExist());

        // 2. 草稿内登记消费、收票准入，整单保存明细
        long entryId = createEntry(session, filingId, "800", "2026-11-20T10:00:00.000+00:00");
        long invoiceId = receiveInvoice(session, "F-INV-001", "800");
        selectEvidence(session, filingId, invoiceId);
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(saveBody("直报住宿", costCenter, entryId, invoiceId, "800")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.lineCount").value(1))
                .andExpect(jsonPath("$.reimburseTotal").value(800))
                .andExpect(jsonPath("$.sourceApplicationId").doesNotExist());

        // 3. 一次提交 → 报销单提交、申请绑定、零余额往来账户
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("submitted"))
                .andExpect(jsonPath("$.roundNo").value(1))
                .andExpect(jsonPath("$.sourceApplicationId").exists());

        ReimbursementOrder order = orderDAO.findById(filingId);
        ExpenseCurrentAccount account = accountDAO.findByApplication(
                order.getSourceApplication().getId(), order.getSourceApplication().getSource());
        assertNotNull(account);
        assertEquals(0, account.getBalance().getAmount().compareTo(BigDecimal.ZERO));
    }

    // UC-02-02 §7.1：显式选入后先保持未配对；配对与解除只改行级关系，移出才释放本单占用。
    @Test
    void selectsPairsUnpairsAndRemovesEvidenceWithoutLosingOrderOwnership() throws Exception {
        // 1. 建立草稿、消费和准入票据，并显式选入本单
        String costCenter = "CC-EVIDENCE-1";
        MockHttpSession session = sessionOf(newClaimant("F1010", "凭证用户", "6222-F1010", costCenter));
        long filingId = createFiling(session, "凭证操作", costCenter);
        long entryId = createEntry(session, filingId, "100", "2026-11-20T10:00:00.000+00:00");
        long invoiceId = receiveInvoice(session, "F-EVIDENCE-001", "100");
        mockMvc.perform(post(BASE + "/" + filingId + "/evidences/" + invoiceId + "/select")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.selectedInvoices[0].id").value(invoiceId))
                .andExpect(jsonPath("$.unpairedInvoices[0].id").value(invoiceId));

        // 2. 先保存一条未配票明细，确保选入集合不因整单保存被覆盖
        MvcResult saved = mockMvc.perform(put(BASE + "/" + filingId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"凭证操作\",\"costCenter\":\"" + costCenter
                                + "\",\"lines\":[{\"entryId\":" + entryId
                                + ",\"pairedInvoiceIds\":[],\"reimburseAmount\":100}]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.selectedInvoices[0].id").value(invoiceId))
                .andExpect(jsonPath("$.unpairedInvoices[0].id").value(invoiceId))
                .andReturn();
        long lineId = ((Number) JsonPath.read(
                saved.getResponse().getContentAsString(), "$.lines[0].id")).longValue();

        // 3. 已选未配对票据阻断提交，材料仍完整留在草稿
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"));
        mockMvc.perform(get(BASE + "/" + filingId).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.selectedInvoices[0].id").value(invoiceId))
                .andExpect(jsonPath("$.unpairedInvoices[0].id").value(invoiceId));

        // 4. 显式配对 → 票据转为本行已配对
        mockMvc.perform(post(BASE + "/" + filingId + "/evidences/" + invoiceId + "/pair/" + lineId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.unpairedInvoices").isEmpty())
                .andExpect(jsonPath("$.lines[0].invoices[0].id").value(invoiceId));

        // 5. 解除配对 → 票据仍在本单、继续独占，只回到未配对
        mockMvc.perform(post(BASE + "/" + filingId + "/evidences/" + invoiceId + "/unpair/" + lineId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.selectedInvoices[0].id").value(invoiceId))
                .andExpect(jsonPath("$.unpairedInvoices[0].id").value(invoiceId))
                .andExpect(jsonPath("$.lines[0].invoices").isEmpty());

        // 6. 重新配对后移出 → 同次解除配对并释放占用；明细保留
        mockMvc.perform(post(BASE + "/" + filingId + "/evidences/" + invoiceId + "/pair/" + lineId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk());
        mockMvc.perform(delete(BASE + "/" + filingId + "/evidences/" + invoiceId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.selectedInvoices").isEmpty())
                .andExpect(jsonPath("$.unpairedInvoices").isEmpty())
                .andExpect(jsonPath("$.lineCount").value(1))
                .andExpect(jsonPath("$.lines[0].invoices").isEmpty());
        mockMvc.perform(get(INVOICES).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.id == " + invoiceId + ")].occupied")
                        .value(org.hamcrest.Matchers.contains(false)));
    }

    // 整单保存只接受已选入票据；任一输入非法时既有明细、配对和金额完整保留。
    @Test
    void rejectsUnselectedOrRepeatedEvidenceWithoutChangingSavedMaterials() throws Exception {
        // 1. 建立一条已配对明细作为既有事实
        String costCenter = "CC-EVIDENCE-2";
        MockHttpSession session = sessionOf(newClaimant("F1011", "原子保存", "6222-F1011", costCenter));
        long filingId = createFiling(session, "原子保存", costCenter);
        long firstEntryId = createEntry(session, filingId, "100", "2026-11-20T10:00:00.000+00:00");
        long secondEntryId = createEntry(session, filingId, "50", "2026-11-21T10:00:00.000+00:00");
        long selectedInvoiceId = receiveInvoice(session, "F-EVIDENCE-002", "100");
        long unselectedInvoiceId = receiveInvoice(session, "F-EVIDENCE-003", "50");
        selectEvidence(session, filingId, selectedInvoiceId);
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(saveBody("原子保存", costCenter, firstEntryId, selectedInvoiceId, "100")))
                .andExpect(status().isOk());

        // 2. 未选入票据偷渡到明细 → 拒绝且原明细不变
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"原子保存\",\"costCenter\":\"" + costCenter
                                + "\",\"lines\":[{\"entryId\":" + firstEntryId
                                + ",\"pairedInvoiceIds\":[" + selectedInvoiceId + "],\"reimburseAmount\":100},"
                                + "{\"entryId\":" + secondEntryId
                                + ",\"pairedInvoiceIds\":[" + unselectedInvoiceId + "],\"reimburseAmount\":50}]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVOICE_NOT_SELECTED"));
        mockMvc.perform(get(BASE + "/" + filingId).session(session))
                .andExpect(jsonPath("$.lineCount").value(1))
                .andExpect(jsonPath("$.reimburseTotal").value(100))
                .andExpect(jsonPath("$.selectedInvoices[0].id").value(selectedInvoiceId))
                .andExpect(jsonPath("$.lines[0].invoices[0].id").value(selectedInvoiceId));

        // 3. 同一票据跨两行 → 拒绝，不能由 Set 静默去重后提交半成品
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"原子保存\",\"costCenter\":\"" + costCenter
                                + "\",\"lines\":[{\"entryId\":" + firstEntryId
                                + ",\"pairedInvoiceIds\":[" + selectedInvoiceId + "],\"reimburseAmount\":100},"
                                + "{\"entryId\":" + secondEntryId
                                + ",\"pairedInvoiceIds\":[" + selectedInvoiceId + "],\"reimburseAmount\":50}]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVOICE_REUSED"));
        mockMvc.perform(get(BASE + "/" + filingId).session(session))
                .andExpect(jsonPath("$.lineCount").value(1))
                .andExpect(jsonPath("$.reimburseTotal").value(100))
                .andExpect(jsonPath("$.lines[0].invoices[0].id").value(selectedInvoiceId));
    }

    // V3/V7：缺票阻断提交且整体不生效，补齐票据后同一草稿重提成功。
    @Test
    void blocksSubmitUntilInvoiceIsCompleteWithoutSideEffects() throws Exception {
        // 1. 草稿保存一条暂缺票据的明细
        String costCenter = "CC-FILE-2";
        MockHttpSession session = sessionOf(newClaimant("F1002", "李四", "6222-F1002", costCenter));
        long filingId = createFiling(session, "直报交通", costCenter);
        long entryId = createEntry(session, filingId, "128", "2026-11-20T10:00:00.000+00:00");
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"直报交通\",\"costCenter\":\"" + costCenter
                                + "\",\"lines\":[{\"entryId\":" + entryId
                                + ",\"pairedInvoiceIds\":[],\"reimburseAmount\":128}]}"))
                .andExpect(status().isOk());

        // 2. 尝试提交 → 缺票门禁拒绝；不成立申请、不开户，草稿与占用保留
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"));
        mockMvc.perform(get(BASE + "/" + filingId).session(session))
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.sourceApplicationId").doesNotExist())
                .andExpect(jsonPath("$.lineCount").value(1));
        assertEquals(0, sizeOf(accountDAO.accountsOfEmployee(employeeIdOf("F1002"), EMPLOYEE_SOURCE)));

        // 3. 补票并重存后提交 → 成功
        long invoiceId = receiveInvoice(session, "F-INV-002", "128");
        selectEvidence(session, filingId, invoiceId);
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(saveBody("直报交通", costCenter, entryId, invoiceId, "128")))
                .andExpect(status().isOk());
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("submitted"));
    }

    // V5：驳回回草稿（保留明细与占用），修改事由后重提 → 同一申请新轮次、不重复开户。
    @Test
    void revisesRejectedFilingOnSameApplication() throws Exception {
        // 1. 整单提交后由审批侧驳回（审批登记见步骤 11 工作台）
        String costCenter = "CC-FILE-3";
        MockHttpSession session = sessionOf(newClaimant("F1003", "王五", "6222-F1003", costCenter));
        long filingId = createFiling(session, "直报住宿", costCenter);
        long entryId = createEntry(session, filingId, "600", "2026-11-20T10:00:00.000+00:00");
        long invoiceId = receiveInvoice(session, "F-INV-003", "600");
        selectEvidence(session, filingId, invoiceId);
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(saveBody("直报住宿", costCenter, entryId, invoiceId, "600")))
                .andExpect(status().isOk());
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk());
        ReimbursementOrder order = orderDAO.findById(filingId);
        long applicationId = order.getSourceApplication().getId();
        approvalService.pendingApprovalOf(order).pendingApproval_reject("补充事由");

        // 2. 详情呈现驳回结论；修改事由与材料后重提 → 同一申请、轮次 2、账户仍为一户
        mockMvc.perform(get(BASE + "/" + filingId).session(session))
                .andExpect(jsonPath("$.status").value("rejected"))
                .andExpect(jsonPath("$.rejectReason").value("补充事由"));
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(saveBody("直报住宿与市内交通", costCenter, entryId, invoiceId, "600")))
                .andExpect(status().isOk());
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("submitted"))
                .andExpect(jsonPath("$.roundNo").value(2))
                .andExpect(jsonPath("$.sourceApplicationId").value(applicationId));
        assertEquals(1, sizeOf(accountDAO.accountsOfEmployee(employeeIdOf("F1003"), EMPLOYEE_SOURCE)));
    }

    // V2/V6：他人按不存在处理；本人作废后释放占用且不可再提交（REV-EXP-13、REV-EXP-46）。
    @Test
    void enforcesSelfServiceAndAbandonsTerminally() throws Exception {
        // 1. 甲建立草稿并占用一笔消费；乙访问与操作全部按不存在处理
        String costCenter = "CC-FILE-4";
        MockHttpSession owner = sessionOf(newClaimant("F1004", "甲", "6222-F1004", costCenter));
        MockHttpSession other = sessionOf(newClaimant("F1005", "乙", "6222-F1005", costCenter));
        long filingId = createFiling(owner, "本人直报", costCenter);
        long entryId = createEntry(owner, filingId, "100", "2026-11-20T10:00:00.000+00:00");
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(owner)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"本人直报\",\"costCenter\":\"" + costCenter
                                + "\",\"lines\":[{\"entryId\":" + entryId
                                + ",\"pairedInvoiceIds\":[],\"reimburseAmount\":100}]}"))
                .andExpect(status().isOk());
        mockMvc.perform(get(BASE + "/" + filingId).session(other)).andExpect(status().isNotFound());
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(other)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"代办\",\"costCenter\":\"" + costCenter + "\",\"lines\":[]}"))
                .andExpect(status().isNotFound());
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(other)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isNotFound());
        mockMvc.perform(get(BASE).session(other)).andExpect(jsonPath("$.total").value(0));

        // 2. 乙不得把自己的消费塞进甲的填报；甲的消费仍归甲
        long otherFilingId = createFiling(other, "乙的直报", costCenter);
        long otherEntryId = createEntry(other, otherFilingId, "50", "2026-11-20T10:00:00.000+00:00");
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(owner)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"本人直报\",\"costCenter\":\"" + costCenter
                                + "\",\"lines\":[{\"entryId\":" + otherEntryId
                                + ",\"pairedInvoiceIds\":[],\"reimburseAmount\":50}]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"));

        // 3. 本人作废草稿 → 终态，提交被拒绝
        mockMvc.perform(post(BASE + "/" + filingId + "/abandon")
                        .session(owner)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"行程取消\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("abandoned"))
                .andExpect(jsonPath("$.statusLabel").value("已作废"));
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(owner)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("FILING_NOT_DRAFT"));
    }

    // V2/V8（驳回后）：驳回回草稿后仍可作废；已成立的申请保留，可在其上重新建单，同一申请至多一张活动单（REV-EXP-55）。
    @Test
    void rebuildsRejectedFilingOnItsApplicationAfterAbandon() throws Exception {
        // 1. 提交后被驳回 → 回草稿，报销单已绑定首份直报申请
        String costCenter = "CC-FILE-7";
        MockHttpSession session = sessionOf(newClaimant("F1008", "孙八", "6222-F1008", costCenter));
        long filingId = createFiling(session, "直报住宿", costCenter);
        long entryId = createEntry(session, filingId, "500", "2026-11-20T10:00:00.000+00:00");
        long invoiceId = receiveInvoice(session, "F-INV-ABA", "500");
        selectEvidence(session, filingId, invoiceId);
        mockMvc.perform(put(BASE + "/" + filingId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(saveBody("直报住宿", costCenter, entryId, invoiceId, "500")))
                .andExpect(status().isOk());
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk());
        ReimbursementOrder rejected = orderDAO.findById(filingId);
        long firstApplicationId = rejected.getSourceApplication().getId();
        approvalService.pendingApprovalOf(rejected).pendingApproval_reject("行程变更");
        mockMvc.perform(get(BASE + "/" + filingId).session(session))
                .andExpect(jsonPath("$.status").value("rejected"));

        // 2. 驳回后的草稿作废 → 终态；原申请与零余额账户保留，报销单不可再提交
        mockMvc.perform(post(BASE + "/" + filingId + "/abandon")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"不再报销\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("abandoned"));
        ReimbursementOrder abandoned = orderDAO.findById(filingId);
        assertTrue(abandoned.isAbandoned());
        assertEquals(firstApplicationId, abandoned.getSourceApplication().getId());
        assertEquals(1, sizeOf(accountDAO.accountsOfEmployee(employeeIdOf("F1008"), EMPLOYEE_SOURCE)));
        mockMvc.perform(post(BASE + "/" + filingId + "/submit")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("FILING_NOT_DRAFT"));

        // 3. 在原申请上重新建单（V8、REV-EXP-55）：绑定同一申请，事由与归属沿申请只读；
        //    原单消费随作废一并作废（REV-EXP-51），新单重新登记消费，票据已释放可复用
        MvcResult rebuiltResult = mockMvc.perform(post(BASE + "/from-application/" + firstApplicationId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.sourceApplicationId").value(firstApplicationId))
                .andExpect(jsonPath("$.purpose").value("直报住宿"))
                .andReturn();
        long rebuiltFilingId = idOf(rebuiltResult);

        // 4. 同一申请已有活动单时再次补报 → 拒绝，既有活动单不变
        mockMvc.perform(post(BASE + "/from-application/" + firstApplicationId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isBadRequest());

        // 5. 补齐材料并提交 → 不成立新申请、不重复开户，报销单仍引用原申请
        long rebuiltEntryId = createEntry(session, rebuiltFilingId, "500", "2026-11-20T10:00:00.000+00:00");
        selectEvidence(session, rebuiltFilingId, invoiceId);
        mockMvc.perform(put(BASE + "/" + rebuiltFilingId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(saveBody("直报住宿", costCenter, rebuiltEntryId, invoiceId, "500")))
                .andExpect(status().isOk());
        mockMvc.perform(post(BASE + "/" + rebuiltFilingId + "/submit")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("submitted"));
        ReimbursementOrder rebuilt = orderDAO.findById(rebuiltFilingId);
        assertEquals(firstApplicationId, rebuilt.getSourceApplication().getId());
        assertEquals(1, sizeOf(accountDAO.accountsOfEmployee(employeeIdOf("F1008"), EMPLOYEE_SOURCE)));
    }

    // V4：员工主数据缺收款账户时拒绝建档，不产生填报（REV-EXP-28）。
    @Test
    void rejectsCreatingFilingWithoutReceivingAccount() throws Exception {
        MockHttpSession session = sessionOf(newClaimant("F1006", "赵六", null, "CC-FILE-5"));
        mockMvc.perform(post(BASE)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"直报住宿\",\"costCenter\":\"CC-FILE-5\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"));
        mockMvc.perform(get(BASE).session(session)).andExpect(jsonPath("$.total").value(0));
    }

    // 重复收票：同号票据第二次收票被查重拒绝，票据保留为被拒状态可纠正后重验（UC-16-01 V3）。
    @Test
    void rejectsDuplicateInvoiceAndKeepsItForCorrection() throws Exception {
        // 1. 同一发票号码收两次 → 第二次被拒，可征召的已准入票据仍只有一张
        String costCenter = "CC-FILE-6";
        MockHttpSession session = sessionOf(newClaimant("F1007", "钱七", "6222-F1007", costCenter));
        receiveInvoice(session, "F-INV-DUP", "300");
        mockMvc.perform(post(INVOICES)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(invoiceBody("F-INV-DUP", "300")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("rejected"))
                .andExpect(jsonPath("$.rejectionReason").value(org.hamcrest.Matchers.containsString("查重命中")));

        // 2. 票据清单同时呈现已准入与被拒票据
        mockMvc.perform(get(INVOICES).session(session))
                .andExpect(jsonPath("$", org.hamcrest.Matchers.hasSize(2)));
    }

    // 统一任务清单的员工侧取数（UC-02-03 草稿、REV-EXP-53）：直报草稿待提交出现在员工名下任务里，作废后销办。
    @Test
    void listsDirectFilingDraftInEmployeeTodoUntilAbandoned() throws Exception {
        // 1. 准备员工与归属，创建直报填报草稿
        String costCenter = "CC-FILE-TODO";
        MockHttpSession session = sessionOf(newClaimant("F1101", "张三", "6222-F1101", costCenter));
        long filingId = createFiling(session, "直报住宿", costCenter);

        // 2. 员工任务清单出现「报销单待提交」任务；详情指向这张直报填报
        String tasks = mockMvc.perform(get(TASKS).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("filingDraft"))
                .andExpect(jsonPath("$.items[0].status").value("processing"))
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get(TASKS + "/" + TaskJson.taskId(tasks, "filingDraft")).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("directFiling"))
                .andExpect(jsonPath("$.objectId").value(filingId))
                .andExpect(jsonPath("$.detail.status").value("draft"));

        // 3. 作废草稿 → 任务销办，员工清单为空
        mockMvc.perform(post(BASE + "/" + filingId + "/abandon")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"不再报销\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("abandoned"));
        mockMvc.perform(get(TASKS).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());
    }

    private long createFiling(MockHttpSession session, String purpose, String costCenter) throws Exception {
        MvcResult created = mockMvc.perform(post(BASE)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"" + purpose + "\",\"costCenter\":\"" + costCenter + "\"}"))
                .andExpect(status().isOk())
                .andReturn();
        return idOf(created);
    }

    private long createEntry(MockHttpSession session, long filingId, String amount, String occurredAt)
            throws Exception {
        MvcResult created = mockMvc.perform(post(ENTRIES)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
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
                        .header(CSRF_HEADER, "XMLHttpRequest")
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
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.selectedInvoices[?(@.id == " + invoiceId + ")]").exists());
    }

    private String invoiceBody(String invoiceNo, String amount) {
        return "{\"invoiceNo\":\"" + invoiceNo + "\",\"invoiceCode\":\"0443\","
                + "\"issuedAt\":\"2026-11-20T10:00:00.000+00:00\",\"faceAmount\":" + amount + ","
                + "\"faceCurrency\":\"CNY\",\"buyerName\":\"" + COMPANY_NAME + "\","
                + "\"buyerTaxpayerNo\":\"" + COMPANY_TAXPAYER_NO + "\"}";
    }

    private String saveBody(String purpose, String costCenter, long entryId, long invoiceId, String amount) {
        return "{\"purpose\":\"" + purpose + "\",\"costCenter\":\"" + costCenter + "\",\"lines\":[{\"entryId\":"
                + entryId + ",\"pairedInvoiceIds\":[" + invoiceId + "],\"reimburseAmount\":" + amount + "}]}";
    }

    private Account newClaimant(String employeeId, String name, String accountNo, String costCenter) {
        employeeService.createEmployee(employeeId, name, accountNo, accountNo == null ? null : name);
        Account account = accessAccountDAO.findByAccountId(employeeId);
        assertNotNull(account);
        account.resetToTemporaryPassword(TEMP_PASSWORD);
        account.changeOwnPassword(TEMP_PASSWORD, FINAL_PASSWORD);
        catalogService.bootstrapExpenseClaimant(employeeId);
        costCenterAssignmentDAO.grant(employeeId, costCenter);
        return account;
    }

    private MockHttpSession sessionOf(Account account) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(AuthInterceptor.SESSION_ACCOUNT_ID, account.getAccountId());
        return session;
    }

    private Long employeeIdOf(String employeeId) {
        Employee employee = employeeDAO.findByEmployeeId(employeeId);
        return employee.getId();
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
}
