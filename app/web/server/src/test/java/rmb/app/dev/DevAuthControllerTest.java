package rmb.app.dev;

import static org.junit.jupiter.api.Assertions.assertNotNull;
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
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import rmb.app.web.auth.AuthInterceptor;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.organization.EmployeeService;

// 开发免密快捷登录（仅 !prod）：账号列表、免密建立会话、跳过待首改门禁；
// 未携带 CSRF 头拒绝、不可登录账号拒绝。会话本身不改账号状态与密码。
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem:rmb-app-dev-auth;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.dev.seed=false",
        "app.dev.quick-login=true",
        // 本类断言的是「账号表里只有它自己造的账号」，关掉首启引导以免 admin 干扰
        "app.admin.bootstrap=false"
})
@Transactional
class DevAuthControllerTest {

    private static final String CSRF_HEADER = "X-Requested-With";
    private static final String CSRF_VALUE = "XMLHttpRequest";
    private static final String DEV_BASE = "/api/auth/dev";

    @Autowired
    private WebApplicationContext webContext;

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private EmployeeService employeeService;

    private MockMvc mockMvc;

    @BeforeEach
    void setUpMockMvc() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    // 免密登录建立会话并跳过首改门禁：/me 报告无需改密，业务端点可访问；账号仍处于待首改状态。
    @Test
    void quickLoginSkipsPasswordChangeGateWithoutMutatingAccount() throws Exception {
        // 1. 准备：建档开通的同工号账号仍待首改
        employeeService.createEmployee("D1001", "走查员工", "6222-D1001", "走查员工");
        Account account = accountDAO.findByAccountId("D1001");
        assertNotNull(account);

        // 2. 普通会话命中首改门禁：业务端点拒绝，/me 报告须改密
        MockHttpSession plain = new MockHttpSession();
        plain.setAttribute(AuthInterceptor.SESSION_ACCOUNT_ID, "D1001");
        mockMvc.perform(get("/api/auth/permissions").session(plain))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("PASSWORD_CHANGE_REQUIRED"));
        mockMvc.perform(get("/api/auth/me").session(plain))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.passwordChangeRequired").value(true));

        // 3. 动作：免密登录 → 报告无需改密；同一会话可访问业务端点
        MvcResult login = mockMvc.perform(post(DEV_BASE + "/login")
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"D1001\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accountId").value("D1001"))
                .andExpect(jsonPath("$.passwordChangeRequired").value(false))
                .andReturn();
        MockHttpSession devSession = (MockHttpSession) login.getRequest().getSession(false);
        assertNotNull(devSession);
        mockMvc.perform(get("/api/auth/me").session(devSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.passwordChangeRequired").value(false));
        mockMvc.perform(get("/api/auth/permissions").session(devSession))
                .andExpect(status().isOk());

        // 4. 检查：账号状态未改，仍是待首改（密码规则与状态机不受影响）
        mockMvc.perform(get("/api/auth/me").session(plain))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.passwordChangeRequired").value(true));
    }

    // 账号列表：只列可登录账号并带员工姓名；停用账号不出现。
    @Test
    void listsLoginableAccountsWithEmployeeName() throws Exception {
        // 1. 准备：一个员工账号、一个无身份的纯管理账号，后者随后停用
        employeeService.createEmployee("D1002", "李四", "6222-D1002", "李四");
        accountDAO.create("dev-admin");
        accountDAO.findByAccountId("dev-admin").disableAccount();

        // 2. 动作与检查：只余员工账号，带员工姓名
        mockMvc.perform(get(DEV_BASE + "/accounts"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].accountId").value("D1002"))
                .andExpect(jsonPath("$.items[0].employeeName").value("李四"));
    }

    // 缺少 X-Requested-With（CSRF 防线）→ 拒绝；不可登录账号 → 拒绝。
    @Test
    void rejectsMissingCsrfHeaderAndUnloginableAccount() throws Exception {
        // 1. 缺少 CSRF 头 → 403，不建立会话
        mockMvc.perform(post(DEV_BASE + "/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"D1001\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("CSRF_REJECTED"));

        // 2. 尝试登录不存在的账号 → 应被拒绝
        mockMvc.perform(post(DEV_BASE + "/login")
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accountId\":\"NOBODY\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("ACCOUNT_NOT_LOGINABLE"));
    }
}
