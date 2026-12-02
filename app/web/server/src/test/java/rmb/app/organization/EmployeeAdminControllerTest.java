package rmb.app.organization;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import com.jayway.jsonpath.JsonPath;

import rmb.app.web.auth.AuthInterceptor;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.accessctl.integration.AccountabilityFromEmployee;
import rmb.domain.external.CostCenterFixtureDAO;
import rmb.domain.external.EmployeeCostCenterAssignmentFixtureDAO;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeDAO;

// 员工档案接口验收（UC-11-01 建档与账号开通、UC-11-02 离职）：
// 经真实拦截器与权限门禁走 MockMvc，验证建档联动开号与一次性临时密码、自动绑定流程身份、
// 维护拒绝、账号占用拒绝且无档案残留、离职终止绑定账号与终态只读。
@SpringBootTest(
        properties = {
                "db.url=jdbc:hsqldb:mem:rmb-app-employee-admin;DB_CLOSE_DELAY=-1",
                "db.ddl=create"
        })
@Transactional
class EmployeeAdminControllerTest {

    private static final String CSRF_HEADER = "X-Requested-With";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";

    @Autowired
    private WebApplicationContext webContext;

    private MockMvc mockMvc;

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private AccessCatalogService catalogService;

    @Autowired
    private EmployeeDAO employeeDAO;

    @Autowired
    private CostCenterFixtureDAO costCenterFixtureDAO;

    @Autowired
    private EmployeeCostCenterAssignmentFixtureDAO costCenterAssignmentDAO;

    @BeforeEach
    void setUpMockMvc() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    @Test
    void createsEmployeeAndListsWithFilters() throws Exception {
        // 1. 准备：组织管理员会话
        MockHttpSession adminSession = sessionOf(newActiveOrgAdmin("org-admin-a"));

        // 2. 建档：工号、姓名、收款账户一次提交（UC-11-01 步骤 1-3）：
        //    费用归属不再随档案维护（REV-ORG-05）；账号由系统自动开通、临时密码随本次响应一次性返回（步骤 4-5，REV-ORG-04）
        MvcResult created = mockMvc.perform(post("/api/organization/employees")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"T1001\",\"name\":\"王五\","
                                + "\"accountNo\":\"6222 0202 0000 9999\",\"accountName\":\"王五\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.employee.employeeId").value("T1001"))
                .andExpect(jsonPath("$.employee.status").value("onjob"))
                .andExpect(jsonPath("$.employee.accountNo").value("6222 0202 0000 9999"))
                .andExpect(jsonPath("$.employee.costCenters.length()").value(0))
                .andExpect(jsonPath("$.temporaryPassword").isNotEmpty())
                .andExpect(jsonPath("$.workflowIdentityBound").value(true))
                .andReturn();
        String temporaryPassword = JsonPath.read(created.getResponse().getContentAsString(),
                "$.temporaryPassword");

        // 2.1 联动结果：同工号账号已开通、待首改、已绑定该员工的流程身份（REV-ORG-07），临时密码可直接登录
        Account provisioned = accountDAO.findByAccountId("T1001");
        assertNotNull(provisioned);
        assertTrue(Boolean.TRUE.equals(provisioned.isPasswordChangeRequired()));
        assertNotNull(provisioned.getAccountability());
        assertEquals("T1001", provisioned.getAccountId());
        assertEquals("rmb.domain.organization.Employee", provisioned.getAccountability().getSource());
        assertEquals(provisioned, accountDAO.authenticate("T1001", temporaryPassword));

        // 2.2 费用归属只读回显：外部系统授权后可查到编码与名称，本系统不提供维护入口（REV-ORG-05）
        seedCostCenterAssignment("T1001", "CC-RD-PLATFORM", "研发中心-平台组");
        mockMvc.perform(get("/api/organization/employees/T1001").session(adminSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.costCenters.length()").value(1))
                .andExpect(jsonPath("$.costCenters[0].code").value("CC-RD-PLATFORM"))
                .andExpect(jsonPath("$.costCenters[0].name").value("研发中心-平台组"));

        // 3. 列表：工号筛选与姓名模糊筛选均可见；流程身份回显即自动开通的同工号账号
        mockMvc.perform(get("/api/organization/employees")
                        .session(adminSession)
                        .param("employeeId", "T1001"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].name").value("王五"))
                .andExpect(jsonPath("$.items[0].boundAccountId").value("T1001"));
        mockMvc.perform(get("/api/organization/employees")
                        .session(adminSession)
                        .param("name", "王"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1));

        // 4. 重复工号 → 拒绝且不收养既有档案（UC-11-01 V1）
        mockMvc.perform(post("/api/organization/employees")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"T1001\",\"name\":\"另一个人\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("EMPLOYEE_ID_TAKEN"));
        Employee stored = employeeDAO.findByEmployeeId("T1001");
        assertNotNull(stored);
        assertTrue("王五".equals(stored.getName()));

        // 5. 姓名为空 → 领域拒绝（UC-11-01 V2）
        mockMvc.perform(post("/api/organization/employees")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"T1002\",\"name\":\"  \"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"));
        assertNull(employeeDAO.findByEmployeeId("T1002"));
    }

    @Test
    void rejectsOnboardingWhenAccountIdentifierOccupied() throws Exception {
        // 1. 准备：组织管理员会话 + 一个以工号命名的既有账号（先于建档存在、未绑定，已完成首改）
        MockHttpSession adminSession = sessionOf(newActiveOrgAdmin("org-admin-e"));
        Account existing = newActiveAccount("T5001");

        // 2. 建档 T5001 → 同工号账号已被占用，拒绝且不收养既有账号（UC-11-01 V7）
        mockMvc.perform(post("/api/organization/employees")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"T5001\",\"name\":\"吴五\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("ACCOUNT_ID_TAKEN"));

        // 3. 失败后无中间态：档案不成立，既有账号未被接管或改动（REV-ORG-04 结论 4）
        assertNull(employeeDAO.findByEmployeeId("T5001"));
        Account kept = accountDAO.findByAccountId("T5001");
        assertEquals(existing, kept);
        assertEquals(kept, accountDAO.authenticate("T5001", FINAL_PASSWORD));
        assertNull(kept.getAccountability());
    }

    @Test
    void updateProfileRejectsAccountNameMismatchAndKeepsRecord() throws Exception {
        // 1. 准备：已建档案（UC-11-01 步骤 4 维护）
        MockHttpSession adminSession = sessionOf(newActiveOrgAdmin("org-admin-b"));
        mockMvc.perform(post("/api/organization/employees")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"T2001\",\"name\":\"赵六\","
                                + "\"accountNo\":\"6222 0202 0000 1111\",\"accountName\":\"赵六\"}"))
                .andExpect(status().isOk());

        // 2. 户名与姓名不一致 → 拒绝，档案保持原值（UC-11-01 V3）
        mockMvc.perform(post("/api/organization/employees/T2001/profile")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"赵六\",\"accountNo\":\"6222 0202 0000 2222\",\"accountName\":\"别人\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"));
        Employee afterReject = employeeDAO.findByEmployeeId("T2001");
        assertTrue("6222 0202 0000 1111".equals(afterReject.getAccountNo()));

        // 3. 姓名与账户同步修改 → 成功；费用归属只读跟随外部目录，不随档案维护变化（REV-ORG-05）
        seedCostCenterAssignment("T2001", "CC-EAST", "华东区");
        seedCostCenterAssignment("T2001", "CC-NORTH", "华北区");
        mockMvc.perform(post("/api/organization/employees/T2001/profile")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"赵七\",\"accountNo\":\"6222 0202 0000 2222\",\"accountName\":\"赵七\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("赵七"))
                .andExpect(jsonPath("$.accountName").value("赵七"))
                .andExpect(jsonPath("$.costCenters.length()").value(2));

        // 4. 收款账户可整对清空（UC-11-01 V5：先建档后补录）
        mockMvc.perform(post("/api/organization/employees/T2001/profile")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"赵七\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accountNo").doesNotExist());
    }

    @Test
    void resignTerminatesAutoBoundAccountAndKeepsRecordReadOnly() throws Exception {
        // 1. 准备：组织管理员 + 建档（同工号账号自动开通即绑定流程身份，REV-ORG-07）
        MockHttpSession adminSession = sessionOf(newActiveOrgAdmin("org-admin-c"));
        mockMvc.perform(post("/api/organization/employees")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"T3001\",\"name\":\"孙八\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workflowIdentityBound").value(true));
        Account autoBound = accountDAO.findByAccountId("T3001");
        assertNotNull(autoBound.getAccountability());
        // 完成首改后成为正常账号，用于验证离职后已登录会话即时失效
        autoBound.resetToTemporaryPassword(TEMP_PASSWORD);
        autoBound.changeOwnPassword(TEMP_PASSWORD, FINAL_PASSWORD);
        MockHttpSession targetSession = sessionOf(autoBound);
        mockMvc.perform(get("/api/organization/employees/T3001").session(adminSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.boundAccountId").value("T3001"));

        // 2. 离职 → 档案离职；绑定账号与同工号账号重合只计一次，同工号自动开通账号一并终止（UC-11-02 主流程、REV-ORG-06）
        mockMvc.perform(post("/api/organization/employees/T3001/resign")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.terminatedAccounts").value(1));
        assertTrue(Boolean.TRUE.equals(employeeDAO.findByEmployeeId("T3001").isResigned()));
        assertTrue(Boolean.TRUE.equals(autoBound.isTerminated()));

        // 2.1 终止账号不可再启用（UC-12-02 V10），离职员工账号不会有恢复路径
        mockMvc.perform(post("/api/accessctl/accounts/T3001/enable")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("ACCOUNT_TERMINATED"));
        mockMvc.perform(get("/api/auth/me").session(targetSession))
                .andExpect(status().isUnauthorized());

        // 3. 离职是终态：重复离职与再维护均拒绝（UC-11-01 V6、UC-11-02 V2）
        mockMvc.perform(post("/api/organization/employees/T3001/resign")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"));
        mockMvc.perform(post("/api/organization/employees/T3001/profile")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"孙九\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_REJECTED"));

        // 4. 离职员工不可再绑定流程身份（UC-11-02 V1）
        mockMvc.perform(post("/api/accessctl/accounts/org-admin-c/bind-employee")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"T3001\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("EMPLOYEE_RESIGNED"));
    }

    @Test
    void resignKeepsSameIdAccountBoundToAnotherEmployee() throws Exception {
        // 1. 准备：两名员工各自建档（同工号账号均已自动绑定本人，REV-ORG-07）
        MockHttpSession adminSession = sessionOf(newActiveOrgAdmin("org-admin-f"));
        createEmployee(adminSession, "T6001", "郑一");
        createEmployee(adminSession, "T6002", "郑二");
        // 构造存量错位绑定：自动绑定上线前可由流程 E 产生的「同工号账号绑定其他员工」状态，
        // 现流程已无法产生，只在存量 / 迁移数据中存在（REV-ORG-06 结论 2）
        Employee employeeT6002 = employeeDAO.findByEmployeeId("T6002");
        Account accountT6001 = accountDAO.findByAccountId("T6001");
        Account accountT6002 = accountDAO.findByAccountId("T6002");
        ReflectionTestUtils.setField(accountT6001, "accountability", AccountabilityFromEmployee.toRef(employeeT6002));
        ReflectionTestUtils.setField(accountT6002, "accountability", null);

        // 2. T6001 离职 → 同工号账号已绑定 T6002，归属对方，不随本次离职终止（REV-ORG-06 结论 2）
        mockMvc.perform(post("/api/organization/employees/T6001/resign")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.terminatedAccounts").value(0));
        assertFalse(Boolean.TRUE.equals(accountDAO.findByAccountId("T6001").isTerminated()));

        // 3. T6002 离职 → 此时该账号绑定的是 T6002，随其离职终止（归属以绑定为准）
        mockMvc.perform(post("/api/organization/employees/T6002/resign")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.terminatedAccounts").value(2));
        assertTrue(Boolean.TRUE.equals(accountDAO.findByAccountId("T6001").isTerminated()));
        assertTrue(Boolean.TRUE.equals(accountDAO.findByAccountId("T6002").isTerminated()));
    }

    @Test
    void employeeEndpointsRequireManageEmployeePermission() throws Exception {
        // 1. 准备：只完成首改、未获任何角色的账号
        MockHttpSession staffSession = sessionOf(newActiveAccount("staff-d"));

        // 2. 列表 → 403（权限点门禁）
        mockMvc.perform(get("/api/organization/employees").session(staffSession))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        // 3. 建档 → 403，且未产生档案
        mockMvc.perform(post("/api/organization/employees")
                        .session(staffSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"T4001\",\"name\":\"周十\"}"))
                .andExpect(status().isForbidden());
        assertNull(employeeDAO.findByEmployeeId("T4001"));

        // 4. 无会话 → 401（先于权限判定）
        mockMvc.perform(get("/api/organization/employees"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    // 外部成本中心系统桩（REV-ORG-05）：目录项与员工可选关系都归上游，本系统只读
    private void seedCostCenterAssignment(String employeeId, String code, String name) {
        if (costCenterFixtureDAO.findByCode(code) == null) {
            costCenterFixtureDAO.create(code, name);
        }
        costCenterAssignmentDAO.grant(employeeId, code);
    }

    private void createEmployee(MockHttpSession session, String employeeId, String name) throws Exception {
        mockMvc.perform(post("/api/organization/employees")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"employeeId\":\"" + employeeId + "\",\"name\":\"" + name + "\"}"))
                .andExpect(status().isOk());
    }

    // 建一个已完成首改、绑定权限管理员与组织管理员角色的账号
    private Account newActiveOrgAdmin(String accountId) {
        Account admin = newActiveAccount(accountId);
        catalogService.bootstrapAdmin(accountId);
        catalogService.bootstrapOrganizationAdmin(accountId);
        return admin;
    }

    private Account newActiveAccount(String accountId) {
        Account account = accountDAO.create(accountId);
        account.resetToTemporaryPassword(TEMP_PASSWORD);
        account.changeOwnPassword(TEMP_PASSWORD, FINAL_PASSWORD);
        return account;
    }

    private MockHttpSession sessionOf(Account account) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(AuthInterceptor.SESSION_ACCOUNT_ID, account.getAccountId());
        return session;
    }
}
