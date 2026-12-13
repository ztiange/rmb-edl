package rmb.agent;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Duration;
import java.util.Set;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.AgentTokenService;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.accessctl.Role;
import rmb.domain.accessctl.RoleDAO;
import rmb.domain.organization.EmployeeService;

/**
 * 泛化查询 spike（TECH-20261213-01 P1）：GraphQL 与本工程共存的 go/no-go 证据。
 *
 * 覆盖 employees → assignedRoles 最小链路、令牌与 Scope 门禁、
 * 关系级 RBAC（缺 accessctl:configure 时拒绝）与停用角色披露（REV-QUERY-02）。
 */
@SpringBootTest(classes = AgentApplication.class, properties = {
        "db.url=jdbc:hsqldb:mem=rmb-agent-graph-spike;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.channel=agent",
        "app.audit.file=target/agent-audit-graph-spike.jsonl",
        "app.dev.seed=false",
        "app.fund.statement-archive-dir=target/statement-archive"
})
@Transactional
class AgentGraphQuerySpikeTest {

    private static final String BEARER = "Authorization";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";
    private static final String QUERY = "{\"query\":\"{ employees(name: \\\"张三\\\") "
            + "{ employeeId name status assignedRoles { code name status } } }\"}";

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
    private RoleDAO roleDAO;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    @Test
    void employeeAssignedRolesIncludeDisabledWithStatus() throws Exception {
        Account admin = managementAdmin("graph-admin");
        newEmployee("00101", "张三");
        Role active = roleDAO.findByCode("cashier");
        Role disabled = roleDAO.create("graph-legacy-auditor", "历史审计");
        disabled.disable();
        Account account = accountDAO.findByAccountId("00101");
        account.assignRole(active);
        account.assignRole(disabled);
        String token = managementToken(admin.getAccountId());

        mockMvc.perform(post("/api/agent/graphql").header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).content(QUERY))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.errors").doesNotExist())
                .andExpect(jsonPath("$.data.employees.length()").value(1))
                .andExpect(jsonPath("$.data.employees[0].employeeId").value("00101"))
                .andExpect(jsonPath("$.data.employees[0].assignedRoles.length()").value(2))
                .andExpect(jsonPath("$.data.employees[0].assignedRoles[0].code").value("cashier"))
                .andExpect(jsonPath("$.data.employees[0].assignedRoles[0].status").value("active"))
                .andExpect(jsonPath("$.data.employees[0].assignedRoles[1].code").value("graph-legacy-auditor"))
                .andExpect(jsonPath("$.data.employees[0].assignedRoles[1].status").value("disabled"));
    }

    @Test
    void tokenAndScopeGateApplyToGraphEndpoint() throws Exception {
        Account admin = managementAdmin("graph-scope-admin");
        newEmployee("00102", "张三丰");

        mockMvc.perform(post("/api/agent/graphql")
                        .contentType(MediaType.APPLICATION_JSON).content(QUERY))
                .andExpect(status().isUnauthorized());

        String readOnly = tokenService.issue(admin.getAccountId(), Set.of(AgentScopes.READ),
                "graph-read-only", Duration.ofMinutes(15)).rawToken();
        mockMvc.perform(post("/api/agent/graphql").header(BEARER, "Bearer " + readOnly)
                        .contentType(MediaType.APPLICATION_JSON).content(QUERY))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("AGENT_SCOPE_REQUIRED"));
    }

    @Test
    void relationRequiresAccessctlConfigureBeyondEmployeeManagement() throws Exception {
        Account orgOnly = activeAccount("graph-org-only");
        catalogService.bootstrapOrganizationAdmin(orgOnly.getAccountId());
        newEmployee("00103", "张三三");
        String token = managementToken(orgOnly.getAccountId());

        mockMvc.perform(post("/api/agent/graphql").header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).content(QUERY))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.employees").doesNotExist())
                .andExpect(jsonPath("$.errors[0].message").isNotEmpty());

        String employeesOnly = "{\"query\":\"{ employees(name: \\\"张三三\\\") { employeeId name } }\"}";
        mockMvc.perform(post("/api/agent/graphql").header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).content(employeesOnly))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.errors").doesNotExist())
                .andExpect(jsonPath("$.data.employees[0].employeeId").value("00103"));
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
                "graph-spike", Duration.ofMinutes(15)).rawToken();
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
}
