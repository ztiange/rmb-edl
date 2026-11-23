package rmb.app.auth;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import rmb.app.common.HttpJson;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountService;
import rmb.domain.accessctl.RbacService;

// 鉴权门禁：会话 → 账号有效性 → 待首改限定 → 权限点（架构文档 §4）。
// CSRF 防护：mutating 请求必须携带 X-Requested-With 头（SPA 封装统一添加），
// 配合 SameSite=Strict cookie，阻断跨站表单提交。
@Component
public class AuthInterceptor implements HandlerInterceptor {

    public static final String SESSION_ACCOUNT_ID = "accountId";
    public static final String REQUEST_ACCOUNT = "rmb.account";
    // 仅开发免密登录（DevAuthController）写入：会话跳过「待首改」门禁，不改变账号状态
    public static final String SESSION_DEV_LOGIN = "devQuickLogin";

    public static boolean isDevLogin(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        return session != null && Boolean.TRUE.equals(session.getAttribute(SESSION_DEV_LOGIN));
    }

    @Autowired
    private AccountService accountService;

    @Autowired
    private RbacService rbacService;

    @Override
    @Transactional
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler)
            throws Exception {
        // 1. CSRF：mutating 请求须带 X-Requested-With
        String method = request.getMethod();
        if (("POST".equals(method) || "PUT".equals(method) || "DELETE".equals(method) || "PATCH".equals(method))
                && request.getHeader("X-Requested-With") == null) {
            HttpJson.writeError(response, 403, "CSRF_REJECTED", "缺少 X-Requested-With 请求头");
            return false;
        }

        // 2. 会话身份
        HttpSession session = request.getSession(false);
        String accountId = session == null ? null : (String) session.getAttribute(SESSION_ACCOUNT_ID);
        if (accountId == null) {
            HttpJson.writeError(response, 401, "UNAUTHENTICATED", "未登录");
            return false;
        }

        // 3. 账号有效性（停用、终止账号即使会话未过期也拒绝；终止是离职产生的终态，REV-AC-09）
        Account account = accountService.findByAccountId(accountId);
        if (account == null || Boolean.TRUE.equals(account.isInactive())
                || Boolean.TRUE.equals(account.isTerminated())) {
            HttpJson.writeError(response, 401, "UNAUTHENTICATED", "账号不存在、已停用或已终止");
            return false;
        }
        request.setAttribute(REQUEST_ACCOUNT, account);

        // 4. 待首改账号只能访问改密/登出/me（UC-12-01 V2；指标是状态机 isPasswordChangeRequired）；
        // 开发免密会话用于走查，跳过该门禁但不改账号状态
        boolean mustChange = Boolean.TRUE.equals(account.isPasswordChangeRequired())
                && !isDevLogin(request);
        String path = request.getRequestURI();
        if (mustChange && !path.equals("/api/auth/change-password")
                && !path.equals("/api/auth/logout") && !path.equals("/api/auth/me")) {
            HttpJson.writeError(response, 403, "PASSWORD_CHANGE_REQUIRED", "首次登录须先修改密码");
            return false;
        }

        // 5. 权限点判定
        if (handler instanceof HandlerMethod handlerMethod) {
            RequiresPermission perm = handlerMethod.getMethodAnnotation(RequiresPermission.class);
            if (perm != null && !Boolean.TRUE.equals(
                    rbacService.isAllowed(accountId, perm.resource(), perm.action()))) {
                HttpJson.writeError(response, 403, "FORBIDDEN", "无此操作权限");
                return false;
            }
        }
        return true;
    }
}
