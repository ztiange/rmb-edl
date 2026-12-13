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
import rmb.domain.accessctl.ActionDAO;
import rmb.domain.accessctl.Role;
import rmb.domain.accessctl.RoleDAO;
import rmb.domain.organization.DutyAssignmentDAO;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.organization.EmployeeService;

/**
 * 泛化查询 P2 验收（TECH-20261213-01、UC-12-04 草案、查询可见性矩阵）。
 *
 * 正向覆盖 Q01–Q07 的 GraphQL 表达与本人查询；负向覆盖令牌、Scope、
 * 概念/关系 RBAC、撤权与停用即时生效。Q08 统计口径待 P0 评审，暂不覆盖。
 */
@SpringBootTest(classes = AgentApplication.class, properties = {
        "db.url=jdbc:hsqldb:mem=rmb-agent-graph-query;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.channel=agent",
        "app.audit.file=target/agent-audit-graph-query.jsonl",
        "app.dev.seed=false",
        "app.fund.statement-archive-dir=target/statement-archive"
})
@Transactional
class AgentGraphQueryTest {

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
    private RoleDAO roleDAO;

    @Autowired
    private ActionDAO actionDAO;

    @Autowired
    private DutyAssignmentDAO dutyDAO;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    @Test
    void q01EmployeeRolesIncludeDisabledWithStatus() throws Exception {
        Account admin = managementAdmin("gq-admin");
        newEmployee("00101", "张三");
        Role active = roleDAO.findByCode("cashier");
        Role disabled = roleDAO.create("gq-legacy", "历史审计");
        disabled.disable();
        Account account = accountDAO.findByAccountId("00101");
        account.assignRole(active);
        account.assignRole(disabled);

        graphql(managementToken(admin.getAccountId()),
                "{ employees(name: \"张三\") { items { employeeId name assignedRoles { code status } } } }")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.errors").doesNotExist())
                .andExpect(jsonPath("$.data.employees.items[0].employeeId").value("00101"))
                .andExpect(jsonPath("$.data.employees.items[0].assignedRoles.length()").value(2))
                .andExpect(jsonPath("$.data.employees.items[0].assignedRoles[0].code").value("cashier"))
                .andExpect(jsonPath("$.data.employees.items[0].assignedRoles[0].status").value("active"))
                .andExpect(jsonPath("$.data.employees.items[0].assignedRoles[1].code").value("gq-legacy"))
                .andExpect(jsonPath("$.data.employees.items[0].assignedRoles[1].status").value("disabled"));
    }

    @Test
    void q02ReverseMembersAndQ05Q06Grants() throws Exception {
        Account admin = managementAdmin("gq-role-admin");
        newEmployee("00102", "李四");
        newEmployee("00103", "王五");
        Role cashier = roleDAO.findByCode("cashier");
        accountDAO.findByAccountId("00102").assignRole(cashier);
        accountDAO.findByAccountId("00103").assignRole(cashier);
        Role approver = roleDAO.create("gq-approver", "报销审批");
        approver.grant(actionDAO.findAction("reimbursement", "approveFiling"));
        accountDAO.findByAccountId("00102").assignRole(approver);

        graphql(managementToken(admin.getAccountId()),
                "{ roles(info: \"cashier\") { items { code members { employeeId name } } } }")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.roles.items[0].members.length()").value(2))
                .andExpect(jsonPath("$.data.roles.items[0].members[0].employeeId").value("00102"));

        graphql(managementToken(admin.getAccountId()),
                "{ roles(info: \"gq-approver\") { items { code grants { resourceCode actionCode status } } } }")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.roles.items[0].grants[0].resourceCode").value("reimbursement"))
                .andExpect(jsonPath("$.data.roles.items[0].grants[0].actionCode").value("approveFiling"))
                .andExpect(jsonPath("$.data.roles.items[0].grants[0].status").value("active"));
    }

    @Test
    void q07EmployeeDutiesAndDutyList() throws Exception {
        Account admin = managementAdmin("gq-duty-admin");
        newEmployee("00104", "赵六");
        dutyDAO.assign(DutyCode.financeApproval, "00104");

        graphql(managementToken(admin.getAccountId()),
                "{ employees(employeeId: \"00104\") { items { employeeId duties { code label } } } }")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.employees.items[0].duties[0].code").value("financeApproval"))
                .andExpect(jsonPath("$.data.employees.items[0].duties[0].label").value("财务审批"));

        graphql(managementToken(admin.getAccountId()), "{ duties { code assigneeEmployeeId } }")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.duties.length()").value(2));
    }

    @Test
    void selfRolesWithReadOnlyTokenAndNoManagementScope() throws Exception {
        newEmployee("00105", "钱七");
        Role cashier = roleDAO.findByCode("cashier");
        accountDAO.findByAccountId("00105").assignRole(cashier);
        String selfToken = tokenService.issue("00105", Set.of(AgentScopes.READ),
                "gq-self", Duration.ofMinutes(15)).rawToken();

        graphql(selfToken, "{ myRoles { code name status } }")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.errors").doesNotExist())
                .andExpect(jsonPath("$.data.myRoles[0].code").value("cashier"));

        graphql(selfToken, "{ employees { items { employeeId } } }")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.errors[0].extensions.code").value("AGENT_SCOPE_REQUIRED"))
                .andExpect(jsonPath("$.data").doesNotExist());
    }

    @Test
    void relationRequiresIntersectionOfConceptPermissions() throws Exception {
        Account orgOnly = activeAccount("gq-org-only");
        catalogService.bootstrapOrganizationAdmin(orgOnly.getAccountId());
        newEmployee("00106", "孙八");
        String token = managementToken(orgOnly.getAccountId());

        graphql(token, "{ employees(name: \"孙八\") { items { employeeId assignedRoles { code } } } }")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.errors[0].extensions.code").value("FORBIDDEN"))
                .andExpect(jsonPath("$.data").doesNotExist());

        graphql(token, "{ employees(name: \"孙八\") { items { employeeId name } } }")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.errors").doesNotExist())
                .andExpect(jsonPath("$.data.employees.items[0].employeeId").value("00106"));
    }

    @Test
    void tokenGateAndRevocationTakeEffectImmediately() throws Exception {
        Account admin = managementAdmin("gq-gate-admin");
        newEmployee("00107", "周九");

        mockMvc.perform(post("/api/agent/graphql")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"query\":\"{ duties { code } }\"}"))
                .andExpect(status().isUnauthorized());

        AgentTokenService.Issued issued = tokenService.issue(admin.getAccountId(),
                Set.of(AgentScopes.READ, AgentScopes.MANAGEMENT_READ),
                "gq-revoke", Duration.ofMinutes(15));
        graphql(issued.rawToken(), "{ duties { code } }")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.errors").doesNotExist());
        tokenService.revoke(admin.getAccountId(), issued.token().tokenId());
        graphql(issued.rawToken(), "{ duties { code } }")
                .andExpect(status().isUnauthorized());

        String live = managementToken(admin.getAccountId());
        admin.disableAccount();
        graphql(live, "{ duties { code } }")
                .andExpect(status().isUnauthorized());
    }

    @Test
    void unknownFieldRejectedBySchemaValidation() throws Exception {
        Account admin = managementAdmin("gq-schema-admin");
        graphql(managementToken(admin.getAccountId()), "{ employees { items { salary } } }")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").doesNotExist())
                .andExpect(jsonPath("$.errors[0].message").isNotEmpty());
    }

    @Test
    void q08RoleMemberCountsDeduplicateOnjobAndListDisabledSeparately() throws Exception {
        Account admin = managementAdmin("gq-count-admin");
        newEmployee("00108", "吴一");
        newEmployee("00109", "吴二");
        newEmployee("00110", "吴三");
        employeeDAO.resign("00110");
        Role cashier = roleDAO.findByCode("cashier");
        Role disabled = roleDAO.create("gq-count-legacy", "停用统计角色");
        disabled.disable();
        accountDAO.findByAccountId("00108").assignRole(cashier);
        accountDAO.findByAccountId("00109").assignRole(cashier);
        accountDAO.findByAccountId("00110").assignRole(cashier);
        accountDAO.findByAccountId("00108").assignRole(disabled);

        graphql(managementToken(admin.getAccountId()),
                "{ roleMemberCounts { roleCode roleStatus onjobEmployeeCount } }")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.errors").doesNotExist())
                .andExpect(jsonPath("$.data.roleMemberCounts[?(@.roleCode=='cashier')].onjobEmployeeCount")
                        .value(2))
                .andExpect(jsonPath("$.data.roleMemberCounts[?(@.roleCode=='gq-count-legacy')].roleStatus")
                        .value("disabled"))
                .andExpect(jsonPath("$.data.roleMemberCounts[?(@.roleCode=='gq-count-legacy')].onjobEmployeeCount")
                        .value(1));
    }

    @Test
    void queryDeeperThanTwoLevelsRejectedBeforeFetching() throws Exception {
        Account admin = managementAdmin("gq-depth-admin");
        newEmployee("00111", "郑一");
        graphql(managementToken(admin.getAccountId()),
                "{ employees { items { assignedRoles { members { employeeId } } } } }")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").doesNotExist())
                .andExpect(jsonPath("$.errors[0].extensions.code").value("QUERY_TOO_DEEP"));
    }

    private org.springframework.test.web.servlet.ResultActions graphql(String token, String query) throws Exception {
        String escaped = query.replace("\\", "\\\\").replace("\"", "\\\"");
        String body = "{\"query\":\"" + escaped + "\"}";
        return mockMvc.perform(post("/api/agent/graphql").header(BEARER, "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(body));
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
                "gq-management", Duration.ofMinutes(15)).rawToken();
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
