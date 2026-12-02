package rmb.app.evidence;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import rmb.app.web.auth.AuthInterceptor;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.evidence.CompanyRegistrationDAO;

// 公司开票信息只读查询（UC-16-01 §3）：登录用户均可查看抬头与税号；
// 未配置时明确返回 configured=false，而不是猜测或报错。
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem=rmb-company-info;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.dev.seed=false",
        "app.admin.bootstrap=false",
        // 关闭首启登记，由各测试按需建立公司资料
        "app.evidence.company-name=",
        "app.evidence.company-taxpayer-no="
})
@Transactional
class CompanyInfoControllerTest {

    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";
    private static final String BASE = "/api/evidence/company";

    @Autowired
    private WebApplicationContext webContext;

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private CompanyRegistrationDAO companyDAO;

    private MockMvc mockMvc;

    @BeforeEach
    void setUpMockMvc() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    // 未配置：登录用户仍可查询，页面据此提示「开票信息尚未配置」，收票与提交会被拒。
    @Test
    void reportsUnconfiguredCompanyWithoutGuessing() throws Exception {
        // 1. 准备一个已正常启用的普通账号
        MockHttpSession session = sessionOf(normalAccount("company-viewer-a"));

        // 2. 查询 → 返回未配置，不带任何抬头或税号
        mockMvc.perform(get(BASE).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.configured").value(false));
    }

    // 已登记：返回当前公司全称与纳税人识别号，供员工开票和收票核对。
    @Test
    void returnsCurrentCompanyRegistration() throws Exception {
        // 1. 登记公司资料并准备登录会话
        companyDAO.create("示例公司", "91310000TEST");
        MockHttpSession session = sessionOf(normalAccount("company-viewer-b"));

        // 2. 查询 → 抬头与税号逐字返回
        mockMvc.perform(get(BASE).session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.configured").value(true))
                .andExpect(jsonPath("$.fullName").value("示例公司"))
                .andExpect(jsonPath("$.taxpayerNo").value("91310000TEST"));
    }

    // 未登录：仍由会话门禁拒绝，不因不挂业务权限码而放开。
    @Test
    void rejectsAnonymousAccess() throws Exception {
        mockMvc.perform(get(BASE))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    private Account normalAccount(String accountId) {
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
