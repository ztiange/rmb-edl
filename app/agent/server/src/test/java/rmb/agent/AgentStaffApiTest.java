package rmb.agent;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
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
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import rmb.app.core.fund.FundMatchOrchestrator;
import rmb.app.core.token.AgentTokenService;
import rmb.domain.Money;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.external.CostCenterFixtureDAO;
import rmb.domain.external.EmployeeCostCenterAssignmentFixtureDAO;
import rmb.domain.external.BudgetFixtureDAO;
import rmb.domain.external.QuotaRuleFixtureDAO;
import rmb.domain.external.TaxVerifyFixtureDAO;
import rmb.domain.organization.DutyAssignmentDAO;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.EmployeeService;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.authorder.integration.ExpenseApplicationService;
import rmb.domain.evidence.Invoice;
import rmb.domain.fundexecution.BankStatement;
import rmb.domain.fundexecution.BankStatementDAO;
import rmb.domain.fundexecution.BankStatementImportService;
import rmb.domain.fundexecution.BankStatementRow;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.reimbursement.integration.ExpenseEntryService;
import rmb.domain.reimbursement.integration.InvoiceReceiptService;

/**
 * 员工侧办理链：消费登记、收票、备用金填报（UC-02-01 / UC-16-01 / UC-02-02）。
 *
 * 三条链在助手通道上都要「能登记 → 能看到 → 能引用」，且占用与门禁与页面通道一致。
 */
@SpringBootTest(classes = AgentApplication.class, properties = {
        "db.url=jdbc:hsqldb:mem=rmb-agent-staff;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.channel=agent",
        "app.audit.file=target/agent-audit-staff.jsonl",
        "app.dev.seed=false",
        "rmb.agent.dev-direct-confirm=true",
        "app.fund.statement-archive-dir=target/statement-archive"
})
@Transactional
class AgentStaffApiTest {

    private static final String REGISTERED_ACCOUNT = "98990078801700003226";

    private static final String BEARER = "Authorization";
    private static final String COST_CENTER = "CC-STAFF-1";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";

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
    private TaxVerifyFixtureDAO taxVerifyDAO;

    @Autowired
    private ExpenseEntryService entryService;

    @Autowired
    private InvoiceReceiptService receiptService;

    @Autowired
    private ExpenseApplicationService applicationService;

    @Autowired
    private EmployeeDAO employeeDAO;

    @Autowired
    private QuotaRuleFixtureDAO quotaDAO;

    @Autowired
    private BudgetFixtureDAO budgetDAO;

    @Autowired
    private FundArrangementDAO arrangementDAO;

    @Autowired
    private FundMatchOrchestrator orchestrator;

    @Autowired
    private BankStatementImportService statementImportService;

    @Autowired
    private BankStatementDAO statementDAO;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    // 消费登记：登记 → 出现在可引用清单 → 修改 → 作废后不可再引用。
    @Test
    void registersEditsAndVoidsExpenseEntry() throws Exception {
        newEmployee("S1001", "张三", false);
        seedCostCenters("S1001");
        String token = token("S1001");

        // 1. 先建直报草稿，再在本单内登记消费（REV-EXP-51：不存在单外消费）
        String filingBody = mockMvc.perform(post("/api/agent/filings")
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"客户拜访\",\"costCenter\":\"" + COST_CENTER + "\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long filingId = JsonIds.id(filingBody);

        String created = mockMvc.perform(post("/api/agent/entries")
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"filingId\":" + filingId
                                + ",\"occurredAt\":\"2026-11-20T10:00:00.000+00:00\",\"amount\":800,"
                                + "\"scene\":\"客户拜访\",\"expenseType\":\"交通\",\"paymentMethod\":\"personalCard\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filingId").value(filingId))
                .andExpect(jsonPath("$.amount").value("800"))
                .andExpect(jsonPath("$.used").value(false))
                .andExpect(jsonPath("$.actions.actions[0].action").value("editEntry"))
                .andReturn().getResponse().getContentAsString();
        long entryId = JsonIds.id(created);

        // 2. 列表里能读到它
        mockMvc.perform(get("/api/agent/entries").header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(entryId));

        // 3. 修改金额
        mockMvc.perform(put("/api/agent/entries/" + entryId)
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"occurredAt\":\"2026-11-20T10:00:00.000+00:00\",\"amount\":900,"
                                + "\"scene\":\"客户拜访\",\"expenseType\":\"交通\",\"paymentMethod\":\"personalCard\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.amount").value("900"));

        // 4. 作废（确认动作）
        mockMvc.perform(post("/api/agent/entries/" + entryId + "/void")
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"记错了\"}"))
                .andExpect(status().isOk());

        // 5. 作废后不再出现在本单有效消费清单
        mockMvc.perform(get("/api/agent/entries").header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());
    }

    // 收票：验真准入 → 可引用；购买方抬头不符会被拒并给出原因，纠正后可重验。
    @Test
    void receivesInvoiceAndReportsRejection() throws Exception {
        newEmployee("S1001", "张三", false);
        seedCostCenters("S1001");
        String token = token("S1001");

        // 1. 验真桩：票号 0001 通过
        taxVerifyDAO.create("DEV-INV-0001", true);
        mockMvc.perform(post("/api/agent/invoices")
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(invoiceBody("DEV-INV-0001", "800", "示例公司", "91310000TEST")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("admitted"))
                .andExpect(jsonPath("$.occupied").value(false))
                .andExpect(jsonPath("$.actions.blockedReason").value("已准入，票面定格"));

        // 2. 抬头不符 → 被拒，并给出可读原因
        taxVerifyDAO.create("DEV-INV-0002", true);
        mockMvc.perform(post("/api/agent/invoices")
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(invoiceBody("DEV-INV-0002", "500", "别家公司", "91310000OTHER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("rejected"))
                .andExpect(jsonPath("$.rejectionReason").isNotEmpty())
                .andExpect(jsonPath("$.actions.actions[0].action").value("recheckInvoice"));
    }

    // 备用金填报：引用已放款申请 → 整单保存（消费 + 票据）→ 提交，占用随之生效。
    @Test
    void filesAdvanceReimbursementThroughAgent() throws Exception {
        newEmployee("S1001", "张三", false);
        newEmployee("S2001", "李四", true);
        dutyDAO.assign(DutyCode.financeApproval, "S2001");
        dutyDAO.assign(DutyCode.cashier, "S2001");
        seedCostCenters("S1001", "S2001");
        long applicationId = disbursedAdvance("S1001", "3500");
        long invoiceId = receiveInvoice("S1001", "DEV-INV-0101", "800");
        String token = token("S1001");

        // 1. 可关联申请里只有这笔已放款备用金
        mockMvc.perform(get("/api/agent/advance-filings/options").header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.applications[0].id").value(applicationId))
                .andExpect(jsonPath("$.applications[0].purpose").value("备用金-差旅"));

        // 2. 建草稿并整单保存
        String created = mockMvc.perform(post("/api/agent/advance-filings")
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"applicationId\":" + applicationId + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.status").value("draft"))
                .andReturn().getResponse().getContentAsString();
        long filingId = JsonIds.id(created);

        // 2.1 在本单内登记消费（登记即归属该单）
        String entryBody = mockMvc.perform(post("/api/agent/entries")
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"filingId\":" + filingId
                                + ",\"occurredAt\":\"2026-11-20T10:00:00.000+00:00\",\"amount\":800,"
                                + "\"scene\":\"客户拜访\",\"expenseType\":\"交通\",\"paymentMethod\":\"personalCard\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filingId").value(filingId))
                .andReturn().getResponse().getContentAsString();
        long entryId = JsonIds.id(entryBody);

        mockMvc.perform(post("/api/agent/advance-filings/" + filingId
                                + "/evidences/" + invoiceId + "/select")
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.selectedInvoices[0].id").value(invoiceId))
                .andExpect(jsonPath("$.filing.unpairedInvoices[0].id").value(invoiceId));

        mockMvc.perform(put("/api/agent/advance-filings/" + filingId)
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"lines\":[{\"entryId\":" + entryId + ",\"pairedInvoiceIds\":[" + invoiceId + "]}]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.lineCount").value(1))
                .andExpect(jsonPath("$.filing.reimburseTotal").value("800"))
                .andExpect(jsonPath("$.filing.purpose").value("备用金-差旅"));

        // 3. 任务清单里出现这张备用金填报的草稿任务；办理对象在详情里
        String draftWork = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].taskType").value("filingDraft"))
                .andExpect(jsonPath("$.items[0].taskId").isNumber())
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get("/api/agent/work/" + AgentWriteApiTest.JsonPathValue.taskId(draftWork, "filingDraft"))
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("advanceFiling"))
                .andExpect(jsonPath("$.objectId").value(filingId));

        // 4. 提交 → 待审批；消费与票据被占用
        mockMvc.perform(post("/api/agent/advance-filings/" + filingId + "/submit")
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.status").value("submitted"));

        mockMvc.perform(get("/api/agent/entries").header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].used").value(true))
                .andExpect(jsonPath("$.items[0].actions.blockedReason").value("已在本单成行，删行后才能修改或作废"));
    }

    // 流水导入：上传文件 → 服务端解析并回显预览 → 整批导入 → 批次可查；未登记账号与不可读文件受理前拒绝。
    @Test
    void previewsAndImportsStatementsFromUploadedFile() throws Exception {
        newEmployee("S3001", "王五", false);
        catalogService.bootstrapCashier("S3001");
        String token = token("S3001");

        String[][] rows = {{"20261120", "101500", "800", "", "6222-S1001", "张三", "APP-001", "正常"}};

        // 1. 抬头账号未登记 → 受理前拒绝，不产生批次
        mockMvc.perform(multipart("/api/agent/statements/preview")
                        .file(statementFile("流水-他人账户.xlsx", "9899-OTHER", rows))
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("UNREGISTERED_COMPANY_ACCOUNT"));

        // 2. 字节不可读 → 受理前拒绝（REV-EXP-48）
        mockMvc.perform(multipart("/api/agent/statements/preview")
                        .file(new MockMultipartFile("file", "损坏的流水.xlsx", "application/octet-stream",
                                new byte[] {1, 2, 3}))
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("STATEMENT_FILE_UNREADABLE"));

        // 3. 已登记账号 → 服务端解析出一个可入库行，且回显来源文件与抬头
        mockMvc.perform(multipart("/api/agent/statements/preview")
                        .file(statementFile("流水-正常.xlsx", REGISTERED_ACCOUNT, rows))
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fileName").value("流水-正常.xlsx"))
                .andExpect(jsonPath("$.accountNo").value(REGISTERED_ACCOUNT))
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.newCount").value(1))
                .andExpect(jsonPath("$.errorCount").value(0));

        // 4. 确认后导入 → 整批入库
        mockMvc.perform(multipart("/api/agent/statements/import")
                        .file(statementFile("流水-正常.xlsx", REGISTERED_ACCOUNT, rows))
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.result").value("stored"))
                .andExpect(jsonPath("$.newCount").value(1));

        // 5. 批次可查：批次记录来源文件名与笔数
        mockMvc.perform(get("/api/agent/statements/batches").header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].fileName").value("流水-正常.xlsx"))
                .andExpect(jsonPath("$.items[0].statementCount").value(1));
    }

    // 发票记录批量导入（UC-16-01 V7、REV-EXP-59）：上传文件 → 服务端解析并试算 → 确认后整批入库 → 批次可查；
    // 不可读文件受理前拒绝，不产生批次。
    @Test
    void previewsAndImportsInvoiceRecordsFromUploadedFile() throws Exception {
        newEmployee("S3002", "赵六", false);
        String token = token("S3002");
        taxVerifyDAO.create("DEV-INV-0001", true);
        taxVerifyDAO.create("DEV-INV-0101", true);

        String[][] rows = {
                {"DEV-INV-0001", "310021123456", "2026-11-02", "134.5", "示例公司", "91310000TEST"},
                {"DEV-INV-0101", "310021123457", "2026-11-02", "488", "示例公司", "91310000TEST"}};

        // 1. 字节不可读 → 受理前拒绝（REV-EXP-59），尚无批次
        mockMvc.perform(multipart("/api/agent/invoices/import/preview")
                        .file(new MockMultipartFile("file", "损坏的发票记录.xlsx", "application/octet-stream",
                                new byte[] {1, 2, 3}))
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVOICE_FILE_UNREADABLE"));

        // 2. 试算：服务端解析出两行可入库票据，回显来源文件与统计，不落库
        mockMvc.perform(multipart("/api/agent/invoices/import/preview")
                        .file(invoiceRecordFile("发票记录-正常.xlsx", rows))
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fileName").value("发票记录-正常.xlsx"))
                .andExpect(jsonPath("$.headerRowNo").value(1))
                .andExpect(jsonPath("$.total").value(2))
                .andExpect(jsonPath("$.newCount").value(2))
                .andExpect(jsonPath("$.duplicateCount").value(0))
                .andExpect(jsonPath("$.errorCount").value(0))
                .andExpect(jsonPath("$.items[0].kind").value("newRow"));
        mockMvc.perform(get("/api/agent/invoices/batches").header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());

        // 3. 确认后导入 → 整批入库
        mockMvc.perform(multipart("/api/agent/invoices/import")
                        .file(invoiceRecordFile("发票记录-正常.xlsx", rows))
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.result").value("stored"))
                .andExpect(jsonPath("$.newCount").value(2))
                .andExpect(jsonPath("$.duplicateCount").value(0));

        // 4. 批次可查：来源文件名、导入人与结果
        mockMvc.perform(get("/api/agent/invoices/batches").header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].fileName").value("发票记录-正常.xlsx"))
                .andExpect(jsonPath("$.items[0].operator").value("赵六"))
                .andExpect(jsonPath("$.items[0].result").value("stored"))
                .andExpect(jsonPath("$.items[0].newCount").value(2));
    }

    // 发票记录清单：发票号码 / 发票代码 / 开票日期 / 价税合计 / 购买方名称 / 购买方税号（REV-EXP-59）。
    private MockMultipartFile invoiceRecordFile(String fileName, String[][] rows) throws IOException {
        try (XSSFWorkbook workbook = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = workbook.createSheet("发票记录");
            Row titleRow = sheet.createRow(0);
            String[] columns = {"发票号码", "发票代码", "开票日期", "价税合计", "购买方名称", "购买方税号"};
            for (int index = 0; index < columns.length; index++) {
                titleRow.createCell(index).setCellValue(columns[index]);
            }
            for (int rowIndex = 0; rowIndex < rows.length; rowIndex++) {
                Row row = sheet.createRow(rowIndex + 1);
                for (int column = 0; column < rows[rowIndex].length; column++) {
                    row.createCell(column).setCellValue(rows[rowIndex][column]);
                }
            }
            workbook.write(out);
            return new MockMultipartFile("file", fileName,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", out.toByteArray());
        }
    }

    // 按 UC-13-01 §7.1 的样例形态构造单 sheet xlsx：抬头账号/账户名称 + 明细表头 + 数据行。
    // 用 xlsx（不是 xls）是因为员工从网银导出的就是 xlsx，解析器两种都要吃得下。
    private MockMultipartFile statementFile(String fileName, String accountNo, String[][] rows) throws IOException {
        try (XSSFWorkbook workbook = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = workbook.createSheet("流水");
            Row accountRow = sheet.createRow(0);
            accountRow.createCell(0).setCellValue("账号");
            accountRow.createCell(1).setCellValue(accountNo);
            Row nameRow = sheet.createRow(1);
            nameRow.createCell(0).setCellValue("账户名称");
            nameRow.createCell(1).setCellValue("上海示例公司");
            Row titleRow = sheet.createRow(2);
            String[] columns = {"交易日期", "交易时间", "借方金额", "贷方金额", "对方账号", "对方户名",
                    "交易流水号", "记录状态"};
            for (int index = 0; index < columns.length; index++) {
                titleRow.createCell(index).setCellValue(columns[index]);
            }
            for (int rowIndex = 0; rowIndex < rows.length; rowIndex++) {
                Row dataRow = sheet.createRow(3 + rowIndex);
                for (int cellIndex = 0; cellIndex < rows[rowIndex].length; cellIndex++) {
                    String value = rows[rowIndex][cellIndex];
                    if (value != null && !value.isEmpty()) {
                        dataRow.createCell(cellIndex).setCellValue(value);
                    }
                }
            }
            workbook.write(out);
            return new MockMultipartFile("file", fileName,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", out.toByteArray());
        }
    }

    // 公司登记事实：发票抬头与税号能单独查到，不必绕到填报 options 里。
    @Test
    void readsCompanyInvoiceTitleAndTaxpayerNo() throws Exception {
        newEmployee("S1001", "张三", false);
        String token = token("S1001");

        mockMvc.perform(get("/api/agent/company").header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.configured").value(true))
                .andExpect(jsonPath("$.fullName").value("示例公司"))
                .andExpect(jsonPath("$.taxpayerNo").value("91310000TEST"));
    }

    // 帮手方法 ---------------------------------------------------------------

    private String invoiceBody(String no, String amount, String buyer, String taxpayer) {
        return "{\"invoiceNo\":\"" + no + "\",\"invoiceCode\":\"0443\","
                + "\"issuedAt\":\"2026-11-20T10:00:00.000+00:00\",\"faceAmount\":" + amount + ","
                + "\"faceCurrency\":\"CNY\",\"buyerName\":\"" + buyer + "\","
                + "\"buyerTaxpayerNo\":\"" + taxpayer + "\"}";
    }

    private long receiveInvoice(String employeeId, String invoiceNo, String amount) {
        Employee employee = employeeDAO.findByEmployeeId(employeeId);
        assertNotNull(employee);
        taxVerifyDAO.create(invoiceNo, true);
        Invoice invoice = receiptService.receiveAndCheck(employee, invoiceNo, "0443", new Date(),
                new BigDecimal(amount), "CNY", "示例公司", "91310000TEST", new Date());
        return invoice.getId();
    }

    // 一笔已放款的备用金申请：提交 → 批准生效 → 出纳声明 → 流水匹配（放款登记由编排完成）
    private long disbursedAdvance(String employeeId, String amount) {
        Employee employee = employeeDAO.findByEmployeeId(employeeId);
        assertNotNull(employee);
        Money money = new Money();
        money.setAmount(new BigDecimal(amount));
        money.setCurrency("CNY");
        AdvanceApplication application = applicationService.createAdvanceApplication(
                employee, "备用金-差旅", COST_CENTER, money);
        application.submit(new Date());
        ApplicationProposal proposal = application.getCurrentProposal();
        application.approve(proposal, new Date());

        // 批准即形成付款安排：执行确认时登记放款，随后以一笔同额流水核对
        FundArrangement arrangement = arrangementOf(application.getId());
        orchestrator.declare(arrangement, "王五");
        BankStatementRow row = new BankStatementRow();
        row.setRowNo(2);
        row.setBankRef("APP-ADV-" + application.getId());
        row.setOccurredAt(new Date());
        row.setAmount(money);
        row.setFundDirection(FundDirection.payment);
        row.setCounterpartyAccount(proposal.getReceivingAccount().getAccountNo());
        row.setCounterpartyName("张三");
        row.setRawContent("APP-ADV|" + amount);
        row.setTransactionStatus(rmb.domain.fundexecution.BankStatementTransactionStatus.successful);
        statementImportService.importRows("adv.xls", "98990078801700003226", "S3001", new Date(), List.of(row));
        BankStatement statement = statementDAO.findByAccountAndBankRef("98990078801700003226",
                "APP-ADV-" + application.getId());
        orchestrator.confirm(arrangement, List.of(statement), "王五");
        return application.getId();
    }

    private FundArrangement arrangementOf(long applicationId) {
        for (FundArrangement arrangement : arrangementDAO.pendingArrangements()) {
            if (arrangement.getSource() != null && arrangement.getSource().getId() != null
                    && arrangement.getSource().getId() == applicationId) {
                return arrangement;
            }
        }
        throw new IllegalStateException("批准后应形成付款安排");
    }

    // D5/D10：往来余额与「可发起结清」都由服务端读回，助手不得用「申请金额 − 已报销」自行推算
    // （UC-01-03 §7、REV-EXP-15）。
    @Test
    void advanceApplicationExposesBalanceAndRefundAction() throws Exception {
        newEmployee("S1101", "张三", false);
        newEmployee("S2101", "李四", true);
        dutyDAO.assign(DutyCode.financeApproval, "S2101");
        dutyDAO.assign(DutyCode.cashier, "S2101");
        seedCostCenters("S1101", "S2101");
        long applicationId = disbursedAdvance("S1101", "3500");

        // 1. 已放款：申请详情带往来余额
        mockMvc.perform(get("/api/agent/applications/" + applicationId)
                        .header(BEARER, "Bearer " + token("S1101")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.application.status").value("disbursed"))
                .andExpect(jsonPath("$.application.balance").value("3500"))
                // 2. 仍欠公司且未发起过退款：服务端给出「发起结清退款」，且属于需要确认的动作
                .andExpect(jsonPath("$.application.actions.actions[0].action").value("initiateRefund"))
                .andExpect(jsonPath("$.application.actions.actions[0].requiresConfirmation").value(true));
    }

    // 首张报销单作废后，若备用金仍有余额，则原申请上出现唯一的余额二选一待办
    // （UC-01-03 §7、UC-02-02 V5）：继续报销和发起结清由同一条任务承载。
    @Test
    void abandonedFilingExposesCombinedAdvanceBalanceTask() throws Exception {
        // 1. 准备一位已放款申请人及其系统预建的首张空白报销草稿
        newEmployee("S1201", "张三", false);
        newEmployee("S2201", "李四", true);
        dutyDAO.assign(DutyCode.financeApproval, "S2201");
        dutyDAO.assign(DutyCode.cashier, "S2201");
        seedCostCenters("S1201", "S2201");
        String claimant = token("S1201");
        long applicationId = disbursedAdvance("S1201", "3500");
        String filing = mockMvc.perform(post("/api/agent/advance-filings")
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"applicationId\":" + applicationId + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.status").value("draft"))
                .andReturn().getResponse().getContentAsString();
        long filingId = JsonIds.id(filing);

        // 2. 作废首张草稿 → 当前没有活动报销单，但往来余额仍为正
        mockMvc.perform(post("/api/agent/advance-filings/" + filingId + "/abandon")
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"改走结清\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.status").value("abandoned"));

        // 3. 原申请上出现一条合并任务；继续报销与发起结清两个动作在详情里
        String balanceWork = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].taskType").value("advanceBalance"))
                .andExpect(jsonPath("$.items[0].taskId").isNumber())
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get("/api/agent/work/" + AgentWriteApiTest.JsonPathValue.taskId(balanceWork,
                                "advanceBalance"))
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("advanceBalance"))
                .andExpect(jsonPath("$.objectId").value(applicationId))
                .andExpect(jsonPath("$.detail.actions.actions.length()").value(2))
                .andExpect(jsonPath("$.detail.actions.actions[0].action").value("createAdvanceFiling"))
                .andExpect(jsonPath("$.detail.actions.actions[0].requiresConfirmation").value(false))
                .andExpect(jsonPath("$.detail.actions.actions[1].action").value("initiateRefund"))
                .andExpect(jsonPath("$.detail.actions.actions[1].requiresConfirmation").value(true));
    }

    private String token(String accountId) {
        return tokenService.issue(accountId, Set.of("read", "propose", "confirm"),
                "agent-sess-" + accountId, Duration.ofMinutes(15)).rawToken();
    }

    private void newEmployee(String employeeId, String name, boolean approver) {
        employeeService.createEmployee(employeeId, name, "6222-" + employeeId, name);
        Account account = accountDAO.findByAccountId(employeeId);
        assertNotNull(account);
        account.resetToTemporaryPassword(TEMP_PASSWORD);
        account.changeOwnPassword(TEMP_PASSWORD, FINAL_PASSWORD);
        if (approver) {
            catalogService.bootstrapExpenseApprover(employeeId);
        } else {
            catalogService.bootstrapExpenseClaimant(employeeId);
        }
    }

    private void seedCostCenters(String... employeeIds) {
        costCenterDAO.create(COST_CENTER, "测试中心");
        for (String employeeId : employeeIds) {
            costCenterAssignmentDAO.grant(employeeId, COST_CENTER);
            quotaDAO.create(employeeId, "CNY", money("10000"), 3, money("30000"));
            budgetDAO.create(COST_CENTER, "CNY", money("100000"));
        }
    }

    private Money money(String amount) {
        Money money = new Money();
        money.setAmount(new BigDecimal(amount));
        money.setCurrency("CNY");
        return money;
    }

    static final class JsonIds {
        private JsonIds() {
        }

        static long id(String json) {
            String key = "\"id\":";
            int at = json.indexOf(key);
            assertTrue(at >= 0, "响应里应有 id：" + json);
            int start = at + key.length();
            int end = start;
            while (end < json.length() && Character.isDigit(json.charAt(end))) {
                end++;
            }
            return Long.parseLong(json.substring(start, end));
        }
    }
}
