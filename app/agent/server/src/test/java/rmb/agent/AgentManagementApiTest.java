package rmb.agent;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Duration;
import java.util.Set;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import rmb.app.auth.Permissions;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.AgentTokenService;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.accessctl.ActionDAO;
import rmb.domain.accessctl.Role;
import rmb.domain.accessctl.RoleDAO;
import rmb.domain.external.CostCenterFixtureDAO;
import rmb.domain.external.EmployeeCostCenterAssignmentFixtureDAO;
import rmb.domain.organization.DutyAssignmentDAO;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.organization.EmployeeService;

/**
 * 管理只读 API：管理账号可无员工身份，管理读取 Scope 与 RBAC 必须同时成立。
 */
@SpringBootTest(classes = AgentApplication.class, properties = {
        "db.url=jdbc:hsqldb:mem=rmb-agent-management;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.channel=agent",
        "app.audit.file=target/agent-audit-management.jsonl",
        "app.dev.seed=false",
        "app.fund.statement-archive-dir=target/statement-archive"
})
@Transactional
class AgentManagementApiTest {

    private static final String BEARER = "Authorization";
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
    private EmployeeDAO employeeDAO;

    @Autowired
    private AccessCatalogService catalogService;

    @Autowired
    private DutyAssignmentDAO dutyDAO;

    @Autowired
    private CostCenterFixtureDAO costCenterDAO;

    @Autowired
    private EmployeeCostCenterAssignmentFixtureDAO costCenterAssignmentDAO;

    @Autowired
    private RoleDAO roleDAO;

    @Autowired
    private ActionDAO actionDAO;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    @Test
    void managementAccountWithoutEmployeeReadsSafeOrganizationFacts() throws Exception {
        Account admin = managementAdmin("mgmt-admin");
        newEmployee("00101", "张三");
        newEmployee("00102", "张四");
        newEmployee("E2001", "李四");
        employeeDAO.resign("E2001");
        seedCostCenter("00101", "CC-RD", "研发中心");
        dutyDAO.assign(DutyCode.financeApproval, "00101");
        String token = managementToken(admin.getAccountId());

        mockMvc.perform(get("/api/agent/me").header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accountId").value("mgmt-admin"))
                .andExpect(jsonPath("$.employeeId").doesNotExist());

        // 1. 按姓名包含和状态筛选后再分页，总数保留全部候选
        mockMvc.perform(get("/api/agent/organization/employees")
                        .header(BEARER, "Bearer " + token)
                        .param("name", "张")
                        .param("status", "onjob")
                        .param("page", "0")
                        .param("size", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(2))
                .andExpect(jsonPath("$.page").value(0))
                .andExpect(jsonPath("$.size").value(1))
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].employeeId").value("00101"))
                .andExpect(jsonPath("$.items[0].name").value("张三"))
                .andExpect(jsonPath("$.items[0].costCenters").doesNotExist())
                .andExpect(jsonPath("$.items[0].accountNo").doesNotExist())
                .andExpect(jsonPath("$.items[0].boundAccountId").doesNotExist())
                .andExpect(jsonPath("$.items[0].accountBound").value(true));

        mockMvc.perform(get("/api/agent/organization/employees")
                        .header(BEARER, "Bearer " + token)
                        .param("status", "resigned"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].employeeId").value("E2001"));

        // 2. 详情按工号重读，保留前导零；出站白名单不含收款资料或绑定账号标识
        mockMvc.perform(get("/api/agent/organization/employees/00101")
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.asOf").isNotEmpty())
                .andExpect(jsonPath("$.employee.employeeId").value("00101"))
                .andExpect(jsonPath("$.employee.name").value("张三"))
                .andExpect(jsonPath("$.employee.accountBound").value(true))
                .andExpect(jsonPath("$.employee.costCenters[0].code").value("CC-RD"))
                .andExpect(jsonPath("$.employee.accountNo").doesNotExist())
                .andExpect(jsonPath("$.employee.accountName").doesNotExist())
                .andExpect(jsonPath("$.employee.boundAccountId").doesNotExist());

        // 3. 职责目录包含已指定项；出站时间使用 ISO 字符串
        mockMvc.perform(get("/api/agent/organization/duties").header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(2))
                .andExpect(jsonPath("$.items[0].code").value("financeApproval"))
                .andExpect(jsonPath("$.items[0].assigneeEmployeeId").value("00101"))
                .andExpect(jsonPath("$.items[0].assignedAt").isNotEmpty())
                .andExpect(jsonPath("$.items[1].assigneeEmployeeId").doesNotExist());

        // 4. 非法状态和不存在员工分别拒绝，不退回无条件查询或空详情
        mockMvc.perform(get("/api/agent/organization/employees")
                        .header(BEARER, "Bearer " + token)
                        .param("status", "unknown"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("EMPLOYEE_STATUS_INVALID"));
        mockMvc.perform(get("/api/agent/organization/employees/NO-SUCH")
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("EMPLOYEE_NOT_FOUND"));

        // 5. 管理身份不会因此获得员工申请能力
        mockMvc.perform(get("/api/agent/applications").header(BEARER, "Bearer " + token))
                .andExpect(status().isForbidden());
    }

    @Test
    void roleDetailSeparatesRoleGrantAndMemberFacts() throws Exception {
        Account admin = managementAdmin("mgmt-role-admin");
        Account member = activeAccount("role-member");
        Role role = roleDAO.create("disabled-role", "停用角色");
        role.grant(actionDAO.findAction(Permissions.ACCESSCTL, Permissions.CONFIGURE));
        role.disableGrant(actionDAO.findAction(Permissions.ACCESSCTL, Permissions.CONFIGURE));
        member.assignRole(role);
        role.disable();
        String token = managementToken(admin.getAccountId());

        mockMvc.perform(get("/api/agent/accessctl/roles")
                        .header(BEARER, "Bearer " + token)
                        .param("info", "disabled-role"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].code").value("disabled-role"))
                .andExpect(jsonPath("$.items[0].status").value("disabled"));

        mockMvc.perform(get("/api/agent/accessctl/roles/disabled-role")
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role.status").value("disabled"))
                .andExpect(jsonPath("$.role.grants[0].resourceCode").value(Permissions.ACCESSCTL))
                .andExpect(jsonPath("$.role.grants[0].actionCode").value(Permissions.CONFIGURE))
                .andExpect(jsonPath("$.role.grants[0].status").value("disabled"))
                .andExpect(jsonPath("$.role.members[0]").value("role-member"));
    }

    @Test
    void managementScopeDoesNotExpandOldTokenOrBypassRbac() throws Exception {
        Account admin = managementAdmin("mgmt-scope-admin");
        newEmployee("E3001", "普通员工");
        String readOnly = tokenService.issue(admin.getAccountId(), Set.of(AgentScopes.READ),
                "read-only", Duration.ofMinutes(15)).rawToken();
        String employeeToken = tokenService.issue("E3001",
                Set.of(AgentScopes.READ, AgentScopes.MANAGEMENT_READ),
                "employee-management-scope", Duration.ofMinutes(15)).rawToken();

        // 1. 旧 read 令牌未自动扩权
        mockMvc.perform(get("/api/agent/organization/employees").header(BEARER, "Bearer " + readOnly))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("AGENT_SCOPE_REQUIRED"));

        // 2. Scope 不是 RBAC 替代：普通员工即使有管理读取 Scope 仍被拒绝
        mockMvc.perform(get("/api/agent/organization/employees").header(BEARER, "Bearer " + employeeToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }

    @Test
    void employeeDetailRechecksRoleEvenWhenDutyAccessRemains() throws Exception {
        Account admin = activeAccount("mgmt-duty-only");
        catalogService.bootstrapDutyAdmin(admin.getAccountId());
        catalogService.bootstrapOrganizationAdmin(admin.getAccountId());
        newEmployee("E3010", "员工甲");
        String auth = "Bearer " + managementToken(admin.getAccountId());

        mockMvc.perform(get("/api/agent/organization/employees").header(BEARER, auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].employeeId").value("E3010"));

        admin.revokeRole(roleDAO.findByCode("organization-admin"));
        mockMvc.perform(get("/api/agent/organization/duties").header(BEARER, auth))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/agent/organization/employees/E3010").header(BEARER, auth))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"))
                .andExpect(jsonPath("$.employee").doesNotExist());
    }

    @Test
    void revokedTokenNoLongerOpensEmployeeFromList() throws Exception {
        Account admin = managementAdmin("mgmt-revoked");
        newEmployee("E3011", "员工乙");
        AgentTokenService.Issued issued = tokenService.issue(admin.getAccountId(),
                Set.of(AgentScopes.READ, AgentScopes.MANAGEMENT_READ),
                "management-revoke", Duration.ofMinutes(15));
        String auth = "Bearer " + issued.rawToken();
        mockMvc.perform(get("/api/agent/organization/employees").header(BEARER, auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].employeeId").value("E3011"));

        tokenService.revoke(admin.getAccountId(), issued.token().tokenId());
        mockMvc.perform(get("/api/agent/organization/employees/E3011").header(BEARER, auth))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("AGENT_TOKEN_INVALID"))
                .andExpect(jsonPath("$.employee").doesNotExist());
    }

    @Test
    void managementReadsRecheckCurrentAccountState() throws Exception {
        Account admin = managementAdmin("mgmt-state");
        String auth = "Bearer " + managementToken(admin.getAccountId());
        String path = "/api/agent/organization/employees";
        mockMvc.perform(get(path).header(BEARER, auth)).andExpect(status().isOk());

        admin.resetToTemporaryPassword(TEMP_PASSWORD);
        mockMvc.perform(get(path).header(BEARER, auth))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("PASSWORD_CHANGE_REQUIRED"));
        admin.disableAccount();
        mockMvc.perform(get(path).header(BEARER, auth))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("AGENT_ACCOUNT_UNAVAILABLE"));
        admin.terminateAccount();
        mockMvc.perform(get(path).header(BEARER, auth))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("AGENT_ACCOUNT_UNAVAILABLE"));
    }

    @Test
    void largePageDoesNotWrapAroundToFirstPage() throws Exception {
        Account admin = managementAdmin("mgmt-large-page");
        newEmployee("E4001", "分页员工");
        String token = managementToken(admin.getAccountId());
        for (String path : new String[] {"/api/agent/organization/employees", "/api/agent/accessctl/roles"}) {
            // 2^30 × 4 超出 int 范围，不能回绕成偏移量 0。
            mockMvc.perform(get(path).header(BEARER, "Bearer " + token)
                            .param("page", "1073741824").param("size", "4"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.page").value(1073741824))
                    .andExpect(jsonPath("$.items").isEmpty());
        }
    }

    @Test
    void roleListPaginatesByCodeAcrossPages() throws Exception {
        Account admin = managementAdmin("mgmt-role-pagination");
        roleDAO.create("zz-page-sort", "分页排序");
        roleDAO.create("aa-page-sort", "分页排序");
        roleDAO.create("mm-page-sort", "分页排序");
        String token = managementToken(admin.getAccountId());

        // 1. 先按角色码排序再分页，不能只在当前页内重新排序
        for (int page = 0; page < 3; page++) {
            String expected = switch (page) {
                case 0 -> "aa-page-sort";
                case 1 -> "mm-page-sort";
                default -> "zz-page-sort";
            };
            mockMvc.perform(get("/api/agent/accessctl/roles")
                            .header(BEARER, "Bearer " + token)
                            .param("info", "-page-sort")
                            .param("page", String.valueOf(page))
                            .param("size", "1"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.total").value(3))
                    .andExpect(jsonPath("$.items.length()").value(1))
                    .andExpect(jsonPath("$.items[0].code").value(expected));
        }
    }

    private Account managementAdmin(String accountId) {
        Account account = activeAccount(accountId);
        catalogService.bootstrapAdmin(accountId);
        catalogService.bootstrapOrganizationAdmin(accountId);
        catalogService.bootstrapDutyAdmin(accountId);
        return account;
    }

    private String managementToken(String accountId) {
        return tokenService.issue(accountId,
                Set.of(AgentScopes.READ, AgentScopes.MANAGEMENT_READ),
                "management-read", Duration.ofMinutes(15)).rawToken();
    }

    private Account activeAccount(String accountId) {
        Account account = accountDAO.create(accountId);
        account.resetToTemporaryPassword(TEMP_PASSWORD);
        account.changeOwnPassword(TEMP_PASSWORD, FINAL_PASSWORD);
        return account;
    }

    private void newEmployee(String employeeId, String name) {
        employeeService.createEmployee(employeeId, name, null, null);
        Account account = accountDAO.findByAccountId(employeeId);
        account.resetToTemporaryPassword(TEMP_PASSWORD);
        account.changeOwnPassword(TEMP_PASSWORD, FINAL_PASSWORD);
    }

    private void seedCostCenter(String employeeId, String code, String name) {
        if (costCenterDAO.findByCode(code) == null) {
            costCenterDAO.create(code, name);
        }
        costCenterAssignmentDAO.grant(employeeId, code);
    }
}
