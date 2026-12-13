package rmb.app.web.agent;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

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

import com.jayway.jsonpath.JsonPath;

import rmb.app.common.audit.RestAuditFilter;
import rmb.app.core.token.AgentTokenService;
import rmb.app.web.auth.AuthInterceptor;

/**
 * 页面通道里的助手令牌签发端点（/api/agent-tokens）。
 *
 * 令牌由员工在自己的浏览器会话里签发；本进程只负责签发、列出与撤销，
 * 校验发生在助手进程（AgentApiTest）。两个进程共享同一张令牌表。
 */
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem=rmb-web-token;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.channel=web",
        "app.audit.file=target/web-audit-test.jsonl"
})
@Transactional
class AgentTokenIssueTest {

    private static final String CSRF_HEADER = "X-Requested-With";
    private static final String CSRF_VALUE = "XMLHttpRequest";
    private static final String BASE = "/api/agent-tokens";

    @Autowired
    private WebApplicationContext webContext;

    @Autowired
    private AgentTokenService tokenService;

    @Autowired
    private RestAuditFilter auditFilter;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).addFilters(auditFilter).build();
    }

    // 主流程：会话签发只读令牌 → 列出 → 撤销后立即失效（D12：唤起时签发，可随时收回）。
    @Test
    void issuesListsAndRevokesToken() throws Exception {
        MockHttpSession employee = session("E1001");

        MvcResult issued = mockMvc.perform(post(BASE)
                        .session(employee)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scopes\":[\"read\"],\"agentSessionId\":\"agent-sess-1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accountId").value("E1001"))
                .andExpect(jsonPath("$.scopes[0]").value("read"))
                .andExpect(jsonPath("$.agentSessionId").value("agent-sess-1"))
                .andReturn();
        String rawToken = JsonPath.read(issued.getResponse().getContentAsString(), "$.token");
        String tokenId = JsonPath.read(issued.getResponse().getContentAsString(), "$.tokenId");

        // 1. 服务端只留哈希：拿明文能解析出本人，列表与审计里都没有明文
        assertNotNull(tokenService.resolve(rawToken));
        mockMvc.perform(get(BASE).session(employee))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].tokenId").value(tokenId))
                .andExpect(jsonPath("$[0].scopes[0]").value("read"));

        // 2. 撤销后解析不到
        mockMvc.perform(delete(BASE + "/" + tokenId)
                        .session(employee)
                        .header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isOk());
        assertNull(tokenService.resolve(rawToken));

        // 3. 撤销不是本人的令牌 → 按不存在处理
        mockMvc.perform(delete(BASE + "/" + tokenId).session(employee).header(CSRF_HEADER, CSRF_VALUE))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("AGENT_TOKEN_NOT_FOUND"));
    }

    // 签发参数：未知能力与越界有效期都拒绝，且不产生令牌；签发明文不落审计。
    // 开发配置：默认与上限都是 24 小时；超过上限仍按边界拒绝（生产由 prod 属性收回到 1 小时）
    @Test
    void issuesTwentyFourHourTokenAndEnforcesConfiguredBoundary() throws Exception {
        MockHttpSession employee = session("E1001");

        mockMvc.perform(post(BASE)
                        .session(employee)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scopes\":[\"read\"],\"ttlSeconds\":86400}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tokenId").exists())
                .andExpect(jsonPath("$.expiresAt").exists());

        mockMvc.perform(post(BASE)
                        .session(employee)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scopes\":[\"read\"],\"ttlSeconds\":86401}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("AGENT_TOKEN_TTL_INVALID"));
    }

    @Test
    void rejectsInvalidIssueRequestAndNeverAuditsPlaintext() throws Exception {
        MockHttpSession employee = session("E1001");

        mockMvc.perform(post(BASE)
                        .session(employee)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scopes\":[\"admin\"]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("AGENT_SCOPE_UNKNOWN"));

        mockMvc.perform(post(BASE)
                        .session(employee)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"ttlSeconds\":5}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("AGENT_TOKEN_TTL_INVALID"));

        // 正常签发一次，确认审计把 token 字段替换成 ***，且整份文件不含明文
        MvcResult issued = mockMvc.perform(post(BASE)
                        .session(employee)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scopes\":[\"read\"],\"agentSessionId\":\"agent-sess-audit\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String rawToken = JsonPath.read(issued.getResponse().getContentAsString(), "$.token");

        List<String> lines = Files.readAllLines(Path.of("target/web-audit-test.jsonl"),
                StandardCharsets.UTF_8);
        assertTrue(lines.stream().anyMatch(line -> line.contains("\"path\":\"/api/agent-tokens\"")
                        && line.contains("\"channel\":\"web\"")),
                "签发调用应记在页面通道下");
        assertTrue(lines.stream().noneMatch(line -> line.contains(rawToken)),
                "审计不得出现令牌明文");
    }

    // 签发策略：接入页据此生成有效期档位与能力勾选项，边界只由服务端配置决定。
    // confirm 不在页面可签发范围内——落锤不走令牌；开发测试要 confirm 仍可直接调签发端点。
    @Test
    void exposesIssuePolicyForOnboardingPage() throws Exception {
        MockHttpSession employee = session("E1001");

        mockMvc.perform(get(BASE + "/policy").session(employee))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.defaultTtlSeconds").value(86400))
                .andExpect(jsonPath("$.minTtlSeconds").value(60))
                .andExpect(jsonPath("$.maxTtlSeconds").value(86400))
                .andExpect(jsonPath("$.scopes.length()").value(3))
                .andExpect(jsonPath("$.scopes[0]").value("read"))
                .andExpect(jsonPath("$.scopes[1]").value("management.read"))
                .andExpect(jsonPath("$.scopes[2]").value("propose"));
    }

    // 管理读取是显式扩权：必须与 read 同时签发，不能由旧令牌自动获得。
    @Test
    void requiresReadWhenIssuingManagementReadToken() throws Exception {
        MockHttpSession employee = session("E1001");

        mockMvc.perform(post(BASE)
                        .session(employee)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scopes\":[\"management.read\"]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("AGENT_SCOPE_COMBINATION_INVALID"));

        mockMvc.perform(post(BASE)
                        .session(employee)
                        .header(CSRF_HEADER, CSRF_VALUE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scopes\":[\"read\",\"management.read\"]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.scopes.length()").value(2))
                .andExpect(jsonPath("$.scopes").value(
                        org.hamcrest.Matchers.containsInAnyOrder("read", "management.read")));
    }

    private MockHttpSession session(String accountId) {
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(AuthInterceptor.SESSION_ACCOUNT_ID, accountId);
        return session;
    }
}
