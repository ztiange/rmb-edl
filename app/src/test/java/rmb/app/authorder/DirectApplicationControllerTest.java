package rmb.app.authorder;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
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

import rmb.domain.Money;
import rmb.app.auth.AuthInterceptor;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountService;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.integration.ExpenseApplicationService;
import rmb.domain.external.CostCenterFixtureDAO;
import rmb.domain.external.EmployeeCostCenterAssignmentFixtureDAO;
import rmb.domain.expenseaccount.ExpenseCurrentAccount;
import rmb.domain.expenseaccount.ExpenseCurrentAccountDAO;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.organization.EmployeeService;

// 直报事由登记接口验收（UC-01-02）：经真实拦截器与权限门禁走 MockMvc，
// 验证草稿保存与整体修改、提交即生效并开立零余额往来账户、作废终态，
// 以及本人办理边界（列表只含本人、非本人申请按不存在处理）与无流程身份账号的拒绝。
@SpringBootTest(
        properties = {
                "db.url=jdbc:hsqldb:mem:rmb-app-direct-application;DB_CLOSE_DELAY=-1",
                "db.ddl=create"
        })
@Transactional
class DirectApplicationControllerTest {

    private static final String CSRF_HEADER = "X-Requested-With";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";
    private static final String BASE = "/api/authorder/direct-applications";
    private static final String APPLICATION_SOURCE = "rmb.domain.authorder.ExpenseApplication";

    @Autowired
    private WebApplicationContext webContext;

    private MockMvc mockMvc;

    @Autowired
    private AccountService accountService;

    @Autowired
    private AccessCatalogService catalogService;

    @Autowired
    private EmployeeService employeeService;

    @Autowired
    private ExpenseCurrentAccountDAO accountDAO;

    @Autowired
    private CostCenterFixtureDAO costCenterDAO;

    @Autowired
    private EmployeeCostCenterAssignmentFixtureDAO costCenterAssignmentDAO;

    @Autowired
    private EmployeeDAO employeeDAO;

    @Autowired
    private ExpenseApplicationService applicationService;

    @BeforeEach
    void setUpMockMvc() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    // 员工保存草稿、整体修改、提交登记：申请生效并以申请为来源开立零余额账户（UC-01-02 主流程 1–4、V1）。
    @Test
    void registersDirectApplicationAndOpensZeroBalanceAccount() throws Exception {
        // 1. 准备：员工档案（建档即自动开号并绑定流程身份）、报销经办角色、费用归属候选
        MockHttpSession session = sessionOf(newClaimant("D1001", "赵六", "6222 0202 0000 1111"));
        costCenterDAO.create("CC-DIRECT", "直报测试中心");
        costCenterAssignmentDAO.grant("D1001", "CC-DIRECT");

        // 2. 表单前置信息：收款账户来自员工档案，费用归属候选来自外部成本中心系统
        mockMvc.perform(get(BASE + "/options").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.employeeId").value("D1001"))
                .andExpect(jsonPath("$.receivingAccountNo").value("6222 0202 0000 1111"))
                .andExpect(jsonPath("$.costCenters[0].code").value("CC-DIRECT"));

        // 3. 保存草稿 → 可修改，收款账户已快照
        MvcResult created = mockMvc.perform(post(BASE)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"差旅直报\",\"costCenter\":\"CC-DIRECT\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.purpose").value("差旅直报"))
                .andExpect(jsonPath("$.costCenterName").value("直报测试中心"))
                .andExpect(jsonPath("$.receivingAccountName").value("赵六"))
                .andReturn();
        long applicationId = ((Number) JsonPath.read(
                created.getResponse().getContentAsString(), "$.id")).longValue();

        // 4. 整体修改草稿 → 方案身份不变，内容替换（V1）
        mockMvc.perform(put(BASE + "/" + applicationId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"差旅直报（改）\",\"costCenter\":\"CC-DIRECT\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(applicationId))
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.purpose").value("差旅直报（改）"));

        // 5. 列表只含本人申请
        mockMvc.perform(get(BASE).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(applicationId));

        // 6. 提交登记 → 生效，无审批记录，并以申请为来源开立零余额往来账户（步骤 3–4）
        mockMvc.perform(post(BASE + "/" + applicationId + "/submit")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("effective"))
                .andExpect(jsonPath("$.effectiveAt").isNotEmpty());
        ExpenseCurrentAccount account = accountDAO.findByApplication(applicationId, APPLICATION_SOURCE);
        assertNotNull(account);
        assertEquals(0, account.getBalance().getAmount().compareTo(BigDecimal.ZERO));

        // 7. 生效后不可再修改 → 应被拒绝，已生效内容不变
        mockMvc.perform(put(BASE + "/" + applicationId)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"生效后修改\",\"costCenter\":\"CC-DIRECT\"}"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get(BASE + "/" + applicationId).session(session))
                .andExpect(jsonPath("$.purpose").value("差旅直报（改）"))
                .andExpect(jsonPath("$.status").value("effective"));
    }

    // 作废草稿：留痕放弃登记、进入作废终态，不可再提交（UC-01-02 V2）。
    @Test
    void abandonsDraftAndKeepsItTerminal() throws Exception {
        // 1. 准备并保存草稿
        MockHttpSession session = sessionOf(newClaimant("D1002", "钱七", "6222 0202 0000 2222"));
        long applicationId = createDraft(session, "办公用品直报", "CC-DIRECT2");

        // 2. 本人作废 → 留痕作废原因，状态转作废
        mockMvc.perform(post(BASE + "/" + applicationId + "/abandon")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"不再报销\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("abandoned"))
                .andExpect(jsonPath("$.abandonReason").value("不再报销"))
                .andExpect(jsonPath("$.abandonedBy").value("钱七"));

        // 3. 尝试再提交 → 应被拒绝，仍不生效、未开户
        mockMvc.perform(post(BASE + "/" + applicationId + "/submit")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get(BASE + "/" + applicationId).session(session))
                .andExpect(jsonPath("$.status").value("abandoned"))
                .andExpect(jsonPath("$.effectiveAt").doesNotExist());
        assertEquals(null, accountDAO.findByApplication(applicationId, APPLICATION_SOURCE));
    }

    // 本人办理边界：他人代办按不存在处理，且列表中互不可见（UC-01-02 V10，REV-EXP-13）。
    @Test
    void hidesForeignApplicationFromOtherEmployee() throws Exception {
        // 1. 员工甲保存草稿
        MockHttpSession ownerSession = sessionOf(newClaimant("D1003", "孙八", "6222 0202 0000 3333"));
        long applicationId = createDraft(ownerSession, "本人直报事由", "CC-DIRECT3");

        // 2. 员工乙访问甲的申请 → 按不存在处理
        MockHttpSession otherSession = sessionOf(newClaimant("D1004", "周九", "6222 0202 0000 4444"));
        mockMvc.perform(get(BASE + "/" + applicationId).session(otherSession))
                .andExpect(status().isNotFound());
        mockMvc.perform(post(BASE + "/" + applicationId + "/submit")
                        .session(otherSession)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isNotFound());

        // 3. 员工乙的列表为空，甲的草稿状态不变
        mockMvc.perform(get(BASE).session(otherSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(0));
        mockMvc.perform(get(BASE + "/" + applicationId).session(ownerSession))
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.purpose").value("本人直报事由"));
    }

    // 必填与收款账户缺失均在保存阶段拒绝，不产生申请（UC-01-02 V11、公共规则「必填齐全」）。
    @Test
    void rejectsIncompleteMaterialAndMissingReceivingAccount() throws Exception {
        // 1. 缺少公务事由或费用归属 → 400，不建立申请
        MockHttpSession session = sessionOf(newClaimant("D1005", "吴十", "6222 0202 0000 5555"));
        mockMvc.perform(post(BASE)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"  \",\"costCenter\":\"CC-DIRECT5\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("PURPOSE_REQUIRED"));
        mockMvc.perform(post(BASE)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"差旅直报\",\"costCenter\":\"\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("COST_CENTER_REQUIRED"));
        mockMvc.perform(get(BASE).session(session))
                .andExpect(jsonPath("$.total").value(0));

        // 2. 员工档案缺收款账户 → 保存被领域规则拒绝（400），不建立申请
        MockHttpSession withoutAccount = sessionOf(newClaimant("D1006", "郑十一", null));
        mockMvc.perform(post(BASE)
                        .session(withoutAccount)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"差旅直报\",\"costCenter\":\"CC-DIRECT6\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"));
        mockMvc.perform(get(BASE).session(withoutAccount))
                .andExpect(jsonPath("$.total").value(0));
    }

    // 类别隔离：同一员工同时持有直报与备用金单据时，直报列表与直报入口只认直报（UC-01-02 范围、REV-EXP-13）。
    @Test
    void excludesAdvanceApplicationsFromDirectRegistration() throws Exception {
        // 1. 准备：同一员工各建一份直报草稿与备用金草稿
        MockHttpSession session = sessionOf(newClaimant("D1007", "钱十二", "6222 0202 0000 7777"));
        costCenterDAO.create("CC-ISOLATE", "类别隔离测试中心");
        costCenterAssignmentDAO.grant("D1007", "CC-ISOLATE");
        long directId = createDraft(session, "直报差旅", "CC-ISOLATE");
        Employee employee = employeeDAO.findByEmployeeId("D1007");
        Money amount = new Money();
        amount.setAmount(new BigDecimal("500"));
        amount.setCurrency("CNY");
        ExpenseApplication advance = applicationService.createAdvanceApplication(
                employee, employee, "出差备用金", "CC-ISOLATE", amount);

        // 2. 列表只含直报单据，备用金单据不出现
        mockMvc.perform(get(BASE).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(directId));

        // 3. 以直报入口访问备用金单据 → 按不存在处理，且单据状态不变
        mockMvc.perform(get(BASE + "/" + advance.getId()).session(session))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("APPLICATION_NOT_FOUND"));
        mockMvc.perform(post(BASE + "/" + advance.getId() + "/submit")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("APPLICATION_NOT_FOUND"));
        assertTrue(Boolean.TRUE.equals(advance.getCurrentProposal().getAdvanceForm().isDraft()));
        assertTrue(advance.getEffectiveAt() == null);
    }

    // 未绑定员工流程身份的纯管理账号：可登录，但不能登记直报事由（REV-AC-07）。
    @Test
    void rejectsAccountWithoutEmployeeIdentity() throws Exception {
        // 1. 准备：只有报销经办权限、没有 EmployeeUser 的管理账号
        String accountId = "direct-admin-only";
        Account account = newAccount(accountId);
        catalogService.bootstrapExpenseClaimant(accountId);
        MockHttpSession session = sessionOf(account);

        // 2. 列表与建档均被拒绝，提示需绑定员工流程身份
        mockMvc.perform(get(BASE).session(session))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("EMPLOYEE_IDENTITY_REQUIRED"));
        mockMvc.perform(post(BASE)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"差旅直报\",\"costCenter\":\"CC-X\"}"))
                .andExpect(status().isForbidden());
    }

    // 员工建档（自动开通同工号账号并绑定流程身份）+ 报销经办角色 + 已完成首改
    private Account newClaimant(String employeeId, String name, String accountNo) {
        employeeService.createEmployee(employeeId, name, accountNo, accountNo == null ? null : name);
        catalogService.bootstrapExpenseClaimant(employeeId);
        Account account = accountService.findByAccountId(employeeId);
        assertNotNull(account);
        assertTrue(account.getUser() != null);
        accountService.resetPassword(account, TEMP_PASSWORD);
        accountService.changePassword(account, TEMP_PASSWORD, FINAL_PASSWORD);
        return account;
    }

    private Account newAccount(String accountId) {
        Account account = accountService.provisionAccount(accountId);
        accountService.resetPassword(account, TEMP_PASSWORD);
        accountService.changePassword(account, TEMP_PASSWORD, FINAL_PASSWORD);
        return account;
    }

    private long createDraft(MockHttpSession session, String purpose, String costCenter) throws Exception {
        MvcResult created = mockMvc.perform(post(BASE)
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"" + purpose + "\",\"costCenter\":\"" + costCenter + "\"}"))
                .andExpect(status().isOk())
                .andReturn();
        return ((Number) JsonPath.read(created.getResponse().getContentAsString(), "$.id")).longValue();
    }

    private MockHttpSession sessionOf(Account account) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(AuthInterceptor.SESSION_ACCOUNT_ID, account.getAccountId());
        return session;
    }
}
