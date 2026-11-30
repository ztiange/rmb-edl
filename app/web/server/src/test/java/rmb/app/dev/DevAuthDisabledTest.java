package rmb.app.dev;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

// 关闭开关即无端点：模拟生产环境不可达（连同 @Profile("!prod") 双重门禁）。
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem:rmb-app-dev-auth-off;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.dev.seed=false",
        "app.dev.quick-login=false"
})
class DevAuthDisabledTest {

    @Autowired
    private WebApplicationContext webContext;

    // 开关关闭 → 账号列表端点不存在（404），登录页快捷登录区随之隐藏。
    @Test
    void endpointAbsentWhenQuickLoginDisabled() throws Exception {
        // 1. 准备
        MockMvc mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();

        // 2. 动作与检查：请求开发端点 → 应不被路由
        mockMvc.perform(get("/api/auth/dev/accounts")).andExpect(status().isNotFound());
    }
}
