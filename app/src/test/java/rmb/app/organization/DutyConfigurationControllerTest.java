package rmb.app.organization;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import rmb.app.auth.AuthInterceptor;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountService;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.DutyConfigurationService;
import rmb.domain.organization.EmployeeService;

// 流程职责配置接口验收（UC-11-05、REV-ORG-08）：经真实拦截器与权限门禁走 MockMvc，
// 验证职责目录与当前指定、指定/替换/幂等、一人多职，以及无配置权限、未知职责码与员工不存在时的拒绝。
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem:rmb-app-duty;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        // 关闭开发种子：本类需要「初始未指定任何职责」作为断言前提
        "app.dev.seed=false"
})
@Transactional
class DutyConfigurationControllerTest {

    private static final String CSRF_HEADER = "X-Requested-With";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";
    private static final String BASE = "/api/organization/duties";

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
    private DutyConfigurationService dutyService;

    @BeforeEach
    void setUpMockMvc() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    // 目录与指定：两个职责码固定呈现，未指定为空；可替换指定、重复指定幂等、一人可兼多职（主流程、V1–V3）。
    @Test
    void listsCatalogAndAssignsReplacingIdempotently() throws Exception {
        // 1. 准备：职责管理员账号与两名在职员工
        MockHttpSession admin = sessionOf(newDutyAdmin("duty-admin-a"));
        newEmployee("E-DUTY-1", "张三");
        newEmployee("E-DUTY-2", "李四");

        // 2. 目录：两个职责码均未指定员工（不兜底默认责任人）
        mockMvc.perform(get(BASE).session(admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(2))
                .andExpect(jsonPath("$.items[0].code").value("financeApproval"))
                .andExpect(jsonPath("$.items[0].label").value("财务审批"))
                .andExpect(jsonPath("$.items[0].assigneeEmployeeId").doesNotExist())
                .andExpect(jsonPath("$.items[1].code").value("cashier"))
                .andExpect(jsonPath("$.items[1].label").value("出纳"));

        // 3. 员工候选：在职员工可按姓名筛选
        mockMvc.perform(get(BASE + "/employees").param("name", "张").session(admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].employeeId").value("E-DUTY-1"));

        // 4. 指定财务审批人 → 目录呈现指定结果；重复指定同一员工幂等
        mockMvc.perform(put(BASE + "/financeApproval")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"E-DUTY-1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value("financeApproval"))
                .andExpect(jsonPath("$.assigneeEmployeeId").value("E-DUTY-1"))
                .andExpect(jsonPath("$.assigneeName").value("张三"));
        mockMvc.perform(put(BASE + "/financeApproval")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"E-DUTY-1\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(get(BASE).session(admin))
                .andExpect(jsonPath("$.items[0].assigneeEmployeeId").value("E-DUTY-1"));

        // 5. 换派 → 只保留当前指定；同一员工可兼任出纳（V1、V2）
        mockMvc.perform(put(BASE + "/financeApproval")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"E-DUTY-2\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.assigneeEmployeeId").value("E-DUTY-2"));
        mockMvc.perform(put(BASE + "/cashier")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"E-DUTY-2\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.assigneeEmployeeId").value("E-DUTY-2"));
        assertEquals(2, sizeOf(dutyService.assignments()));
    }

    // 拒绝：无配置权限、未知职责码、缺少员工与员工档案不存在均不改变既有指定（V5、WF-R3）。
    @Test
    void rejectsWithoutPermissionAndInvalidAssignments() throws Exception {
        // 1. 只有报销经办权限的账号 → 目录与指定均被拒绝
        String claimantId = "duty-claimant-a";
        Account claimant = normalAccount(claimantId);
        catalogService.bootstrapExpenseClaimant(claimantId);
        mockMvc.perform(get(BASE).session(sessionOf(claimant)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
        mockMvc.perform(put(BASE + "/financeApproval")
                        .session(sessionOf(claimant))
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"E-DUTY-1\"}"))
                .andExpect(status().isForbidden());

        // 2. 职责管理员：未知职责码 404、员工缺失 400、员工档案不存在 400，且既有指定不变
        MockHttpSession admin = sessionOf(newDutyAdmin("duty-admin-b"));
        mockMvc.perform(put(BASE + "/unknownDuty")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"E-DUTY-1\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("DUTY_CODE_NOT_FOUND"));
        mockMvc.perform(put(BASE + "/financeApproval")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"  \"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("EMPLOYEE_ID_REQUIRED"));
        mockMvc.perform(put(BASE + "/financeApproval")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"E-NOT-EXIST\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"));
        mockMvc.perform(get(BASE).session(admin))
                .andExpect(jsonPath("$.items[0].assigneeEmployeeId").doesNotExist());
    }

    private Account newDutyAdmin(String accountId) {
        Account account = normalAccount(accountId);
        catalogService.bootstrapDutyAdmin(accountId);
        return account;
    }

    private Account normalAccount(String accountId) {
        Account account = accountService.provisionAccount(accountId);
        accountService.resetPassword(account, TEMP_PASSWORD);
        accountService.changePassword(account, TEMP_PASSWORD, FINAL_PASSWORD);
        return account;
    }

    private void newEmployee(String employeeId, String name) {
        employeeService.createEmployee(employeeId, name, null, null);
        assertNotNull(accountService.findByAccountId(employeeId));
    }

    private int sizeOf(Iterable<?> iterable) {
        int size = 0;
        for (Object ignored : iterable) {
            size++;
        }
        return size;
    }

    private MockHttpSession sessionOf(Account account) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(AuthInterceptor.SESSION_ACCOUNT_ID, account.getAccountId());
        return session;
    }
}
