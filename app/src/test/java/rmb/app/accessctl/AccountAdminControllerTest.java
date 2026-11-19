package rmb.app.accessctl;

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
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountService;

// 账号管理接口验收（UC-12-02 流程 B/C/D 与 V3、V4、V7、V10）：
// 经真实拦截器与权限门禁走 MockMvc，验证开通、重置、停用/启用的可观察结果。
// 内存库必须 DB_CLOSE_DELAY=-1（DriverManagerDataSource 每次连接开关库，
// 否则建表连接关闭即销毁，upgrade 查不到记账表）。
@SpringBootTest(
        properties = {
                "db.url=jdbc:hsqldb:mem:rmb-app-account-admin;DB_CLOSE_DELAY=-1",
                "db.ddl=create"
        })
@Transactional
class AccountAdminControllerTest {

    private static final String CSRF_HEADER = "X-Requested-With";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";

    @Autowired
    private WebApplicationContext webContext;

    private MockMvc mockMvc;

    // Boot 4 将 MockMvc 自动配置拆到独立 test 模块；用上下文装配即可复用
    // 已注册的 HandlerMapping 与 AuthInterceptor（拦截器随映射生效）
    @BeforeEach
    void setUpMockMvc() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    @Autowired
    private AccountService accountService;

    @Autowired
    private AccessCatalogService catalogService;

    @Test
    void provisionCreatesPendingAccountAndRejectsDuplicateOrBlankId() throws Exception {
        // 1. 准备：权限管理员会话
        MockHttpSession adminSession = sessionOf(newActiveAdmin("step2-admin-a"));

        // 2. 开通账号 → 成功且处于待首改（流程 C）
        mockMvc.perform(post("/api/accessctl/accounts")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"step2-staff-a\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accountId").value("step2-staff-a"))
                .andExpect(jsonPath("$.status").value("passwordChangeRequired"));

        // 3. 列表精确筛选可见，状态为待首改
        mockMvc.perform(get("/api/accessctl/accounts")
                        .session(adminSession)
                        .param("accountId", "step2-staff-a"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].accountId").value("step2-staff-a"))
                .andExpect(jsonPath("$.items[0].status").value("passwordChangeRequired"));

        // 4. 重复标识 → 拒绝，且不产生第二个账号（V3）
        mockMvc.perform(post("/api/accessctl/accounts")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"step2-staff-a\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("ACCOUNT_ID_TAKEN"));
        mockMvc.perform(get("/api/accessctl/accounts")
                        .session(adminSession)
                        .param("accountId", "step2-staff-a"))
                .andExpect(jsonPath("$.total").value(1));

        // 5. 空标识 → 拒绝
        mockMvc.perform(post("/api/accessctl/accounts")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"   \"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("ACCOUNT_ID_REQUIRED"));
    }

    @Test
    void resetTemporaryPasswordRejectsWeakValueAndForcesChangeOnNextLogin() throws Exception {
        // 1. 准备：管理员会话与一个正常账号
        MockHttpSession adminSession = sessionOf(newActiveAdmin("step2-admin-b"));
        Account staff = newActiveAccount("step2-staff-b");

        // 2. 弱密码（纯字母）→ 拒绝，原密码仍可用（V4）
        mockMvc.perform(post("/api/accessctl/accounts/step2-staff-b/reset-password")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"temporaryPassword\":\"passwordonly\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("WEAK_PASSWORD"));
        mockMvc.perform(post("/api/auth/login")
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(loginBody(staff.getAccountId(), FINAL_PASSWORD)))
                .andExpect(status().isOk());

        // 3. 合规临时密码 → 重置成功并回到待首改（流程 B）
        mockMvc.perform(post("/api/accessctl/accounts/step2-staff-b/reset-password")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"temporaryPassword\":\"" + TEMP_PASSWORD + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("passwordChangeRequired"));

        // 4. 旧密码失效、临时密码可登录且要求先改密（V4 的可观察结果）
        mockMvc.perform(post("/api/auth/login")
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(loginBody(staff.getAccountId(), FINAL_PASSWORD)))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/auth/login")
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(loginBody(staff.getAccountId(), TEMP_PASSWORD)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.passwordChangeRequired").value(true));
    }

    @Test
    void disabledAccountLosesSessionAndLoginUntilEnabled() throws Exception {
        // 1. 准备：管理员会话与一个已登录的正常账号
        MockHttpSession adminSession = sessionOf(newActiveAdmin("step2-admin-c"));
        Account staff = newActiveAccount("step2-staff-c");
        MockHttpSession staffSession = sessionOf(staff);
        mockMvc.perform(get("/api/auth/me").session(staffSession))
                .andExpect(status().isOk());

        // 2. 停用 → 已登录会话立即失效（P7）
        mockMvc.perform(post("/api/accessctl/accounts/step2-staff-c/disable")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("inactive"));
        mockMvc.perform(get("/api/auth/me").session(staffSession))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
        mockMvc.perform(post("/api/auth/login")
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(loginBody("step2-staff-c", FINAL_PASSWORD)))
                .andExpect(status().isUnauthorized());

        // 3. 停用账号不允许重置临时密码（流程 B 前置条件）
        mockMvc.perform(post("/api/accessctl/accounts/step2-staff-c/reset-password")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"temporaryPassword\":\"" + TEMP_PASSWORD + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("ACCOUNT_INACTIVE"));

        // 4. 启用 → 恢复原密码登录，且状态回到正常（不强制改密）
        mockMvc.perform(post("/api/accessctl/accounts/step2-staff-c/enable")
                        .session(adminSession)
                        .header(CSRF_HEADER, "XMLHttpRequest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("active"));
        mockMvc.perform(post("/api/auth/login")
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(loginBody("step2-staff-c", FINAL_PASSWORD)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.passwordChangeRequired").value(false));
    }

    @Test
    void accountAdminEndpointsRequireManageAccountPermission() throws Exception {
        // 1. 准备：无任何角色的正常账号会话
        Account staff = newActiveAccount("step2-staff-d");
        MockHttpSession staffSession = sessionOf(staff);

        // 2. 列表 → 403（权限点门禁）
        mockMvc.perform(get("/api/accessctl/accounts").session(staffSession))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        // 3. 开通 → 403，且未产生账号
        mockMvc.perform(post("/api/accessctl/accounts")
                        .session(staffSession)
                        .header(CSRF_HEADER, "XMLHttpRequest")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"step2-should-not-exist\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
        org.junit.jupiter.api.Assertions.assertNull(accountService.findByAccountId("step2-should-not-exist"));

        // 4. 无会话 → 401（先于权限判定）
        mockMvc.perform(get("/api/accessctl/accounts"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    // 终止账号是终态（REV-AC-09）：列表回显终止，启用 / 重置 / 停用 / 绑定一律拒绝，登录即时拒绝。
    @Test
    void terminatedAccountRejectsAllManagementActions() throws Exception {
            // 1. 准备：管理员会话与正常账号；员工离职联动把账号终止（无管理入口）
            MockHttpSession adminSession = sessionOf(newActiveAdmin("step2-admin-e"));
            Account account = newActiveAccount("step2-staff-e");
            accountService.terminate(account);

            // 2. 列表回显终止状态
            mockMvc.perform(get("/api/accessctl/accounts")
                            .param("accountId", "step2-staff-e")
                            .session(adminSession))
                            .andExpect(status().isOk())
                            .andExpect(jsonPath("$.items[0].status").value("terminated"));

            // 3. 尝试启用 → 应被拒绝，仍为终止（V10）
            mockMvc.perform(post("/api/accessctl/accounts/step2-staff-e/enable")
                            .session(adminSession)
                            .header(CSRF_HEADER, "XMLHttpRequest"))
                            .andExpect(status().isBadRequest())
                            .andExpect(jsonPath("$.code").value("ACCOUNT_TERMINATED"));

            // 4. 尝试重置临时密码 → 应被拒绝
            mockMvc.perform(post("/api/accessctl/accounts/step2-staff-e/reset-password")
                            .session(adminSession)
                            .header(CSRF_HEADER, "XMLHttpRequest")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"temporaryPassword\":\"" + TEMP_PASSWORD + "\"}"))
                            .andExpect(status().isBadRequest())
                            .andExpect(jsonPath("$.code").value("ACCOUNT_TERMINATED"));

            // 5. 尝试停用与绑定流程身份 → 应被拒绝，状态与绑定不变
            mockMvc.perform(post("/api/accessctl/accounts/step2-staff-e/disable")
                            .session(adminSession)
                            .header(CSRF_HEADER, "XMLHttpRequest"))
                            .andExpect(status().isBadRequest())
                            .andExpect(jsonPath("$.code").value("ACCOUNT_TERMINATED"));
            mockMvc.perform(post("/api/accessctl/accounts/step2-staff-e/bind-employee")
                            .session(adminSession)
                            .header(CSRF_HEADER, "XMLHttpRequest")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"employeeId\":\"E-ANY\"}"))
                            .andExpect(status().isBadRequest())
                            .andExpect(jsonPath("$.code").value("ACCOUNT_TERMINATED"));
            org.junit.jupiter.api.Assertions.assertTrue(
                            Boolean.TRUE.equals(accountService.findByAccountId("step2-staff-e").isTerminated()));

            // 6. 原密码登录即时拒绝
            mockMvc.perform(post("/api/auth/login")
                            .header(CSRF_HEADER, "XMLHttpRequest")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(loginBody("step2-staff-e", FINAL_PASSWORD)))
                            .andExpect(status().isUnauthorized());
    }

    // 建一个已完成首改并绑定权限管理员角色的账号（isAllowed 只对正常账号放行）
    private Account newActiveAdmin(String accountId) {
        Account admin = newActiveAccount(accountId);
        catalogService.bootstrapAdmin(accountId);
        return admin;
    }

    // 建一个已完成首改的正常账号
    private Account newActiveAccount(String accountId) {
        Account account = accountService.provisionAccount(accountId);
        accountService.resetPassword(account, TEMP_PASSWORD);
        accountService.changePassword(account, TEMP_PASSWORD, FINAL_PASSWORD);
        return account;
    }

    // 直接写入会话身份：拦截器只读 accountId，随后每次请求都按库内状态复核
    private MockHttpSession sessionOf(Account account) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(AuthInterceptor.SESSION_ACCOUNT_ID, account.getAccountId());
        return session;
    }

    private String loginBody(String accountId, String password) {
        return "{\"accountId\":\"" + accountId + "\",\"password\":\"" + password + "\"}";
    }
}
