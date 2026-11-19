package rmb.app.accessctl;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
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
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import rmb.app.auth.AuthInterceptor;
import rmb.app.auth.Permissions;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountService;

// 角色与授权配置验收（UC-12-01 主流程 2–5、V1 停用授权、V2 撤销授权 / 移除角色、V3 停用角色）：
// 经真实拦截器验证「账号正常 ∧ 角色启用 ∧ 授权启用 ∧ 资源动作匹配」四条件，
// 并验证配置变更即时生效、越权访问后端拒绝、待首改账号不因授权获得通行权。
@SpringBootTest(
        properties = {
                "db.url=jdbc:hsqldb:mem:rmb-app-role-admin;DB_CLOSE_DELAY=-1",
                "db.ddl=create"
        })
@Transactional
class RoleAdminControllerTest {

    private static final String CSRF_HEADER = "X-Requested-With";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";

    @Autowired
    private WebApplicationContext webContext;

    private MockMvc mockMvc;

    @BeforeEach
    void setUpMockMvc() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    @Autowired
    private AccountService accountService;

    @Autowired
    private AccessCatalogService catalogService;

    @Test
    void createRoleRejectsDuplicateBlankAndListsCreatedRole() throws Exception {
        // 1. 准备：权限管理员会话
        MockHttpSession admin = sessionOf(newActiveAdmin("role-admin-a"));

        // 2. 建角色 → 启用状态
        mockMvc.perform(post("/api/accessctl/roles")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"auditor-a\",\"name\":\"审核员\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value("auditor-a"))
                .andExpect(jsonPath("$.status").value("active"));

        // 3. 角色码重复 → 拒绝
        mockMvc.perform(post("/api/accessctl/roles")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"auditor-a\",\"name\":\"另一个\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("ROLE_CODE_TAKEN"));

        // 4. 空角色码 → 拒绝
        mockMvc.perform(post("/api/accessctl/roles")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"  \",\"name\":\"空码\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("ROLE_CODE_REQUIRED"));

        // 5. 列表按码或名称包含筛选可见
        mockMvc.perform(get("/api/accessctl/roles").session(admin).param("info", "audit"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].code").value("auditor-a"))
                .andExpect(jsonPath("$.items[0].name").value("审核员"));
    }

    @Test
    void grantedRolePermitsThenDisableRevokeAndRoleDisableTakeEffectImmediately() throws Exception {
        // 1. 准备：管理员、角色、无角色的正常账号
        MockHttpSession admin = sessionOf(newActiveAdmin("role-admin-b"));
        createRole(admin, "auditor-b", "审核员乙");
        Account staff = newActiveAccount("role-staff-b");
        MockHttpSession staffSession = sessionOf(staff);

        // 2. 未授权：业务端点被拒
        mockMvc.perform(get("/api/accessctl/roles").session(staffSession))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        // 3. 授予 configure 动作并分配角色 → 即时放行（四条件成立）
        grant(admin, "auditor-b", Permissions.ACCESSCTL, Permissions.CONFIGURE);
        addMember(admin, "auditor-b", staff.getAccountId());
        mockMvc.perform(get("/api/accessctl/roles").session(staffSession))
                .andExpect(status().isOk());

        // 4. 停用授权 → 即时拒绝（V1）
        mockMvc.perform(post("/api/accessctl/roles/auditor-b/grants/accessctl/configure/disable")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/accessctl/roles").session(staffSession))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/auth/permissions").session(staffSession))
                .andExpect(jsonPath("$.permissions").isEmpty());

        // 5. 重新授予 → 恢复既有授权记录（幂等）
        grant(admin, "auditor-b", Permissions.ACCESSCTL, Permissions.CONFIGURE);
        mockMvc.perform(get("/api/accessctl/roles").session(staffSession))
                .andExpect(status().isOk());

        // 6. 停用角色 → 全部授权即时失效（V3）
        mockMvc.perform(post("/api/accessctl/roles/auditor-b/disable")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("disabled"));
        mockMvc.perform(get("/api/accessctl/roles").session(staffSession))
                .andExpect(status().isForbidden());

        // 7. 启用角色 → 授权恢复
        mockMvc.perform(post("/api/accessctl/roles/auditor-b/enable")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("active"));
        mockMvc.perform(get("/api/accessctl/roles").session(staffSession))
                .andExpect(status().isOk());

        // 8. 撤销授权 → 即时拒绝（V2）
        mockMvc.perform(delete("/api/accessctl/roles/auditor-b/grants/accessctl/configure")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/accessctl/roles").session(staffSession))
                .andExpect(status().isForbidden());

        // 9. 重新授予后移除角色分配 → 同样即时拒绝（V2 的另一半）
        grant(admin, "auditor-b", Permissions.ACCESSCTL, Permissions.CONFIGURE);
        mockMvc.perform(delete("/api/accessctl/roles/auditor-b/members/" + staff.getAccountId())
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/accessctl/roles").session(staffSession))
                .andExpect(status().isForbidden());
    }

    @Test
    void pendingPasswordAccountWithGrantStillCannotReachBusinessActions() throws Exception {
        // 1. 准备：角色已授予 configure；账号仍处于待首改（V3 前置条件之外的反例）
        MockHttpSession admin = sessionOf(newActiveAdmin("role-admin-c"));
        createRole(admin, "auditor-c", "审核员丙");
        grant(admin, "auditor-c", Permissions.ACCESSCTL, Permissions.CONFIGURE);

        Account pending = accountService.provisionAccount("role-pending-c");
        accountService.resetPassword(pending, TEMP_PASSWORD);
        addMember(admin, "auditor-c", pending.getAccountId());
        MockHttpSession pendingSession = sessionOf(pending);

        // 2. 待首改门禁优先：返回 PASSWORD_CHANGE_REQUIRED 而非放行
        mockMvc.perform(get("/api/accessctl/roles").session(pendingSession))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("PASSWORD_CHANGE_REQUIRED"));

        // 3. 完成首改后同一角色生效
        accountService.changePassword(pending, TEMP_PASSWORD, FINAL_PASSWORD);
        mockMvc.perform(get("/api/accessctl/roles").session(pendingSession))
                .andExpect(status().isOk());
    }

    @Test
    void memberDetailReflectsAssignmentAndInvalidTargetsAreRejected() throws Exception {
        // 1. 准备：角色与成员
        MockHttpSession admin = sessionOf(newActiveAdmin("role-admin-d"));
        createRole(admin, "auditor-d", "审核员丁");
        Account staff = newActiveAccount("role-staff-d");
        addMember(admin, "auditor-d", staff.getAccountId());

        // 2. 详情含成员与授权明细
        mockMvc.perform(get("/api/accessctl/roles/auditor-d").session(admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.members[0]").value("role-staff-d"))
                .andExpect(jsonPath("$.grants").isEmpty());

        // 3. 移除成员后详情为空
        mockMvc.perform(delete("/api/accessctl/roles/auditor-d/members/role-staff-d")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/accessctl/roles/auditor-d").session(admin))
                .andExpect(jsonPath("$.members").isEmpty());

        // 4. 无效目标：角色 / 账号 / 权限点不存在，或未授予即停用
        mockMvc.perform(get("/api/accessctl/roles/no-such-role").session(admin))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("ROLE_NOT_FOUND"));
        mockMvc.perform(post("/api/accessctl/roles/auditor-d/members")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"no-such-account\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("ACCOUNT_NOT_FOUND"));
        mockMvc.perform(post("/api/accessctl/roles/auditor-d/grants")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"resourceCode\":\"accessctl\",\"actionCode\":\"noSuchAction\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("ACTION_NOT_FOUND"));
        mockMvc.perform(post("/api/accessctl/roles/auditor-d/grants/accessctl/configure/disable")
                        .session(admin)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("GRANT_NOT_FOUND"));
    }

    @Test
    void roleEndpointsRequireConfigurePermission() throws Exception {
        // 1. 准备：仅有账号管理权限的账号（无 configure）
        Account manager = newActiveAccount("role-manager-e");
        MockHttpSession managerSession = sessionOf(manager);
        // 仅授予 accessctl:manageAccount 的角色
        MockHttpSession admin = sessionOf(newActiveAdmin("role-admin-e"));
        createRole(admin, "account-manager-e", "账号管理员");
        grant(admin, "account-manager-e", Permissions.ACCESSCTL, Permissions.MANAGE_ACCOUNT);
        addMember(admin, "account-manager-e", manager.getAccountId());

        // 2. 有账号管理权限但无 configure → 角色配置端点拒绝
        mockMvc.perform(get("/api/accessctl/roles").session(managerSession))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
        // 同时验证账号管理端点仍可用（权限点彼此独立）
        mockMvc.perform(get("/api/accessctl/accounts").session(managerSession))
                .andExpect(status().isOk());

        // 3. 匿名 → 401
        mockMvc.perform(get("/api/accessctl/roles"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    private void createRole(MockHttpSession session, String code, String name) throws Exception {
        mockMvc.perform(post("/api/accessctl/roles")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"" + code + "\",\"name\":\"" + name + "\"}"))
                .andExpect(status().isOk());
    }

    private void grant(MockHttpSession session, String roleCode, String resourceCode, String actionCode)
            throws Exception {
        mockMvc.perform(post("/api/accessctl/roles/" + roleCode + "/grants")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"resourceCode\":\"" + resourceCode + "\",\"actionCode\":\"" + actionCode + "\"}"))
                .andExpect(status().isOk());
    }

    private void addMember(MockHttpSession session, String roleCode, String accountId) throws Exception {
        mockMvc.perform(post("/api/accessctl/roles/" + roleCode + "/members")
                        .session(session)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"" + accountId + "\"}"))
                .andExpect(status().isOk());
    }

    private Account newActiveAdmin(String accountId) {
        Account admin = newActiveAccount(accountId);
        catalogService.bootstrapAdmin(accountId);
        return admin;
    }

    private Account newActiveAccount(String accountId) {
        Account account = accountService.provisionAccount(accountId);
        accountService.resetPassword(account, TEMP_PASSWORD);
        accountService.changePassword(account, TEMP_PASSWORD, FINAL_PASSWORD);
        return account;
    }

    private MockHttpSession sessionOf(Account account) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(AuthInterceptor.SESSION_ACCOUNT_ID, account.getAccountId());
        return session;
    }
}
