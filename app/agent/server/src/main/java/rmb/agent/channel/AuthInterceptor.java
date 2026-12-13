package rmb.agent.channel;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.function.HandlerFunction;
import org.springframework.web.servlet.HandlerInterceptor;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import rmb.agent.query.QueryGraphController;
import rmb.app.auth.RequestAttributes;
import rmb.app.auth.PermissionGate;
import rmb.app.common.audit.AuditContext;
import rmb.app.core.token.AgentTokenService;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.app.common.HttpJson;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;

/**
 * 助手入口门禁：Bearer 令牌 → 账号有效性 → 令牌能力 → 代表人的权限。
 *
 * 与人工会话入口是两条独立的门：
 * - 这里不认 session cookie，助手不能复用员工的浏览器会话；
 * - 人工入口也不认 Bearer，令牌不能拿来调页面 API。
 *
 * 权限仍是「令牌能力 ∩ 账号权限」：令牌只是把员工已有的读权限借给助手，
 * 不会让助手看到员工本人看不到的东西；停用、终止与待首改账号即时失效。
 */
@Component
public class AuthInterceptor implements HandlerInterceptor {

    /** 校验通过的令牌与账号放在请求属性里，供控制器与审计读取。 */
    public static final String REQUEST_AGENT_TOKEN = "rmb.agent.token";

    @Autowired
    private AgentTokenService tokenService;

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private PermissionGate permissionGate;

    @Override
    @Transactional
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler)
            throws Exception {
        // 1. 令牌本身
        String rawToken = bearerToken(request);
        if (rawToken == null) {
            HttpJson.writeError(response, 401, "AGENT_TOKEN_REQUIRED", "缺少助手访问令牌");
            return false;
        }
        AgentTokenService.AgentToken token = tokenService.resolve(rawToken);
        if (token == null) {
            HttpJson.writeError(response, 401, "AGENT_TOKEN_INVALID", "助手访问令牌无效、已过期或已撤销");
            return false;
        }

        // 2. 代表的人仍然要是有效账号；停用/终止即时生效（UC-12-03 P7）
        Account account = accountDAO.findByAccountId(token.accountId());
        if (account == null) {
            HttpJson.writeError(response, 401, "AGENT_TOKEN_INVALID", "助手访问令牌对应的账号不存在");
            return false;
        }
        if (Boolean.TRUE.equals(account.isInactive()) || Boolean.TRUE.equals(account.isTerminated())) {
            HttpJson.writeError(response, 401, "AGENT_ACCOUNT_UNAVAILABLE", "账号已停用或已终止");
            return false;
        }
        if (Boolean.TRUE.equals(account.isPasswordChangeRequired())) {
            HttpJson.writeError(response, 403, "PASSWORD_CHANGE_REQUIRED", "首次登录须先修改密码");
            return false;
        }
        request.setAttribute(RequestAttributes.ACCOUNT, account);
        request.setAttribute(REQUEST_AGENT_TOKEN, token);
        // 审计归因走中性属性：app-core 不依赖本模块
        request.setAttribute(AuditContext.AGENT_SESSION_ID, token.agentSessionId());
        request.setAttribute(AuditContext.AGENT_TOKEN_ID, token.tokenId());

        // 3. 令牌能力：第一档只有 read
        // GraphQL 端点由 Boot 自动装配注册为函数式路由，方法注解不在 handler 上；
        // spike 期按路由属性显式声明 scope 与根查询权限，字段级 RBAC 在 DataFetcher 内判定（P2 泛化）。
        if (handler instanceof HandlerFunction<?>
                && request.getAttribute(
                        org.springframework.web.servlet.HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE)
                        instanceof String pattern && pattern.contains("/graphql")) {
            if (!token.scopes().contains(AgentScopes.MANAGEMENT_READ)) {
                HttpJson.writeError(response, 403, "AGENT_SCOPE_REQUIRED",
                        "助手令牌缺少所需能力：" + AgentScopes.MANAGEMENT_READ);
                return false;
            }
            if (!permissionGate.allows(account.getAccountId(), graphQueryMethod())) {
                HttpJson.writeError(response, 403, "FORBIDDEN", "无此操作权限");
                return false;
            }
            return true;
        }
        if (handler instanceof HandlerMethod handlerMethod) {
            RequiresAgentScope scope = handlerMethod.getMethodAnnotation(RequiresAgentScope.class);
            if (scope != null && !token.scopes().contains(scope.value())) {
                HttpJson.writeError(response, 403, "AGENT_SCOPE_REQUIRED",
                        "助手令牌缺少所需能力：" + scope.value());
                return false;
            }
        }

        // 4. 代表人的权限：与人工入口同一份判定
        if (!permissionGate.allows(account.getAccountId(), handler)) {
            HttpJson.writeError(response, 403, "FORBIDDEN", "无此操作权限");
            return false;
        }
        return true;
    }

    private java.lang.reflect.Method graphQueryMethod() {
        try {
            return QueryGraphController.class.getMethod("employees", String.class);
        } catch (NoSuchMethodException e) {
            throw new IllegalStateException("GraphQL 根查询方法缺失", e);
        }
    }

    private String bearerToken(HttpServletRequest request) {
        String header = request.getHeader("Authorization");
        if (header == null || !header.startsWith("Bearer ")) {
            return null;
        }
        String token = header.substring("Bearer ".length()).trim();
        return token.isEmpty() ? null : token;
    }
}
