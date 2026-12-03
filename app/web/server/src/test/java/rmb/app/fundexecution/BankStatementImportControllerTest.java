package rmb.app.fundexecution;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigDecimal;

import org.apache.poi.hssf.usermodel.HSSFWorkbook;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import rmb.app.web.auth.AuthInterceptor;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.fundexecution.BankStatement;
import rmb.domain.fundexecution.BankStatementBatchDAO;
import rmb.domain.fundexecution.BankStatementDAO;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.organization.EmployeeService;

// 银行流水批量导入（步骤 6，UC-13-01 步骤 1–4、V1、V3、V4、V5 ）：
// 经真实拦截器与权限门禁走 MockMvc，覆盖「预览分类不落库 → 确认导入整批入库或整批拒绝 → 批次可查」，
// 以及抬头账号未登记、文件不可读两类受理前拒绝（REV-EXP-43）。
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem:rmb-app-statement;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        // 关闭开发种子：导入前初始事实必须为空，避免开发桩流水/批次污染断言
        "app.dev.seed=false",
        // 已登记公司账户清单以前置配置提供（REV-EXP-43），测试只认本文件构造的账户
        "app.fund.company-accounts=9899-REGISTERED",
        // 原件留存落在 target 下，测试不往用户主目录写文件
        "app.fund.statement-archive-dir=target/statement-archive"
})
@Transactional
class BankStatementImportControllerTest {

    private static final String CSRF_HEADER = "X-Requested-With";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";
    private static final String BASE = "/api/fundexecution/statements";
    private static final String CSRF_VALUE = "XMLHttpRequest";
    private static final String REGISTERED_ACCOUNT = "9899-REGISTERED";
    private static final String UNREGISTERED_ACCOUNT = "9899-OTHER";
    private static final String[] COLUMNS = {"交易日期", "交易时间", "借方金额", "贷方金额", "对方账号", "对方户名",
            "交易流水号", "记录状态"};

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
    private BankStatementDAO statementDAO;

    @Autowired
    private BankStatementBatchDAO batchDAO;

    @BeforeEach
    void setUpMockMvc() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    // 出纳先预览再确认导入：借=付款、贷=收款，重复行不新增，批次可查；预览不落库（步骤 1–4、V1、V3）。
    @Test
    void previewsThenImportsAndDeduplicatesStatements() throws Exception {
        // 1. 准备：出纳账号与两笔有效流水的文件（付款 1200、收款 200）
        MockHttpSession cashier = sessionOf(newCashier("A3101", "钱七", "6222-A3101"));
        MockMultipartFile file = statementFile("银行流水-正常.xls", REGISTERED_ACCOUNT, new String[][] {
                {"20261101", "101500", "1200", "", "6222-0001", "张三", "APP-001", "正常"},
                {"20261102", "093000", "", "200", "6222-0001", "张三", "APP-002", "正常"}});

        // 2. 预览 → 两行可入库，方向口径为借=付款、贷=收款，且不产生流水与批次
        mockMvc.perform(multipart(BASE + "/preview").file(file)
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accountNo").value(REGISTERED_ACCOUNT))
                .andExpect(jsonPath("$.total").value(2))
                .andExpect(jsonPath("$.newCount").value(2))
                .andExpect(jsonPath("$.duplicateCount").value(0))
                .andExpect(jsonPath("$.errorCount").value(0))
                .andExpect(jsonPath("$.items[0].kind").value("newRow"))
                .andExpect(jsonPath("$.items[0].fundDirection").value("payment"))
                .andExpect(jsonPath("$.items[1].fundDirection").value("refund"));
        assertEquals(0, statementDAO.totalCount());
        assertEquals(0, batchDAO.totalCount());

        // 3. 确认导入 → 整批入库，金额存正数、方向单列，批次记录导入人与结果
        mockMvc.perform(multipart(BASE + "/import").file(file)
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.result").value("stored"))
                .andExpect(jsonPath("$.newCount").value(2))
                .andExpect(jsonPath("$.duplicateCount").value(0))
                .andExpect(jsonPath("$.errorCount").value(0))
                .andExpect(jsonPath("$.statementCount").value(2))
                .andExpect(jsonPath("$.importedBy").value("A3101"));
        BankStatement payment = statementDAO.findByAccountAndBankRef(REGISTERED_ACCOUNT, "APP-001");
        assertNotNull(payment);
        assertEquals(0, payment.getAmount().getAmount().compareTo(new BigDecimal("1200")));
        assertEquals(FundDirection.payment, payment.getFundDirection());

        // 4. 再次预览同一文件 → 两行均为重复，不触发整批拒绝
        mockMvc.perform(multipart(BASE + "/preview").file(file)
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.newCount").value(0))
                .andExpect(jsonPath("$.duplicateCount").value(2));

        // 5. 批次列表可查；无导入权限的员工不可见
        mockMvc.perform(get(BASE + "/batches").session(cashier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].result").value("stored"))
                .andExpect(jsonPath("$.items[0].newCount").value(2));
        MockHttpSession claimant = sessionOf(newClaimant("A3102", "孙八", "6222-A3102"));
        mockMvc.perform(get(BASE + "/batches").session(claimant))
                .andExpect(status().isForbidden());
    }

    // 文件含退汇行或借贷两列冲突行时整批拒绝，正常行也不入库，异常消息带 Excel 行号（V3、V4、V5、§4）。
    @Test
    void rejectsWholeBatchWhenAnyRowIsAbnormal() throws Exception {
        // 1. 准备：正常行 + 退汇行 + 借贷两列同时有值的行
        MockHttpSession cashier = sessionOf(newCashier("A3103", "周九", "6222-A3103"));
        MockMultipartFile file = statementFile("银行流水-异常.xls", REGISTERED_ACCOUNT, new String[][] {
                {"20261101", "101500", "300", "", "6222-0001", "张三", "APP-101", "正常"},
                {"20261102", "101600", "100", "", "6222-0001", "张三", "APP-102", "退汇"},
                {"20261103", "101700", "100", "100", "6222-0001", "张三", "APP-103", "正常"}});

        // 2. 预览 → 两行异常并给出定位说明，正常行仍显示可入库
        mockMvc.perform(multipart(BASE + "/preview").file(file)
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.newCount").value(1))
                .andExpect(jsonPath("$.errorCount").value(2))
                .andExpect(jsonPath("$.items[1].kind").value("error"))
                .andExpect(jsonPath("$.items[1].reason").value(org.hamcrest.Matchers.containsString("第5行")))
                .andExpect(jsonPath("$.items[2].reason").value(org.hamcrest.Matchers.containsString("借方与贷方金额")))
                .andExpect(jsonPath("$.items[2].amount").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.items[2].fundDirection").value(org.hamcrest.Matchers.nullValue()));

        // 3. 尝试导入 → 整批拒绝，流水不新增，异常批次留痕
        mockMvc.perform(multipart(BASE + "/import").file(file)
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.result").value("rejected"))
                .andExpect(jsonPath("$.newCount").value(0))
                .andExpect(jsonPath("$.errorCount").value(2))
                .andExpect(jsonPath("$.statementCount").value(0))
                .andExpect(jsonPath("$.errorMessage").value(org.hamcrest.Matchers.containsString("第5行")));
        assertNull(statementDAO.findByAccountAndBankRef(REGISTERED_ACCOUNT, "APP-101"));
        assertEquals(0, statementDAO.totalCount());
        assertEquals(1, batchDAO.totalCount());
    }

    // 抬头账号未登记、文件不可读、未选文件都在受理前拒绝，不产生批次（§3 前置条件 3、REV-EXP-43）。
    @Test
    void rejectsUnreadableFileAndUnregisteredAccountBeforeCreatingBatch() throws Exception {
        // 1. 准备：出纳账号、他人账户的流水文件、不可读的字节流与空上传
        MockHttpSession cashier = sessionOf(newCashier("A3104", "吴十", "6222-A3104"));
        MockMultipartFile otherAccount = statementFile("银行流水-他人账户.xls", UNREGISTERED_ACCOUNT,
                new String[][] {{"20261101", "101500", "100", "", "6222-0001", "张三", "APP-201", "正常"}});
        MockMultipartFile broken = new MockMultipartFile("file", "损坏的流水.xls", "application/vnd.ms-excel",
                "not-an-excel".getBytes());
        MockMultipartFile empty = new MockMultipartFile("file", "空文件.xls", "application/vnd.ms-excel", new byte[0]);

        // 2. 尝试用未登记账户的文件预览 → 拒绝且不产生批次
        mockMvc.perform(multipart(BASE + "/preview").file(otherAccount)
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("UNREGISTERED_COMPANY_ACCOUNT"));

        // 3. 尝试导入不可读文件与空文件 → 分别拒绝
        mockMvc.perform(multipart(BASE + "/import").file(broken)
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("STATEMENT_FILE_UNREADABLE"));
        mockMvc.perform(multipart(BASE + "/import").file(empty)
                        .session(cashier)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("STATEMENT_FILE_REQUIRED"));

        // 4. 受理前拒绝不落任何痕迹
        assertEquals(0, batchDAO.totalCount());
        assertEquals(0, statementDAO.totalCount());
    }

    private Account newCashier(String employeeId, String name, String accountNo) {
        Account account = newEmployee(employeeId, name, accountNo);
        catalogService.bootstrapCashier(employeeId);
        return account;
    }

    private Account newClaimant(String employeeId, String name, String accountNo) {
        Account account = newEmployee(employeeId, name, accountNo);
        catalogService.bootstrapExpenseClaimant(employeeId);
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

    private MockHttpSession sessionOf(Account account) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(AuthInterceptor.SESSION_ACCOUNT_ID, account.getAccountId());
        return session;
    }

    // 按样例形态构造单 sheet 文件：抬头账号/账户名称两行 + 明细表头 + 数据行（数据首行为 Excel 第 4 行）。
    private MockMultipartFile statementFile(String fileName, String accountNo, String[][] rows) throws IOException {
        try (HSSFWorkbook workbook = new HSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = workbook.createSheet("流水");
            Row accountRow = sheet.createRow(0);
            accountRow.createCell(0).setCellValue("账号");
            accountRow.createCell(1).setCellValue(accountNo);
            Row nameRow = sheet.createRow(1);
            nameRow.createCell(0).setCellValue("账户名称");
            nameRow.createCell(1).setCellValue("上海示例公司");
            Row titleRow = sheet.createRow(2);
            for (int index = 0; index < COLUMNS.length; index++) {
                titleRow.createCell(index).setCellValue(COLUMNS[index]);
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
            return new MockMultipartFile("file", fileName, "application/vnd.ms-excel", out.toByteArray());
        }
    }
}
