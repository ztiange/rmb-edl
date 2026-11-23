package rmb.app.auth;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import rmb.app.common.ApiRejection;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountService;
import rmb.domain.accessctl.Grant;
import rmb.domain.accessctl.PasswordPolicy;
import rmb.domain.accessctl.RbacService;
import rmb.domain.accessctl.Role;

// 登录/登出/会话信息/改密/权限清单（架构文档 §4；UC-12-01/UC-12-02）。
// authenticate 失败返回 null，映射 401，不得解引用。
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    public record LoginRequest(String accountId, String password) {
    }

    public record ChangePasswordRequest(String oldPassword, String newPassword) {
    }

    @Autowired
    private AccountService accountService;

    @Autowired
    private RbacService rbacService;

    @PostMapping("/login")
    @Transactional
    public ResponseEntity<?> login(@RequestBody LoginRequest req, HttpServletRequest request) {
        if (req.accountId() == null || req.accountId().isBlank()
                || req.password() == null || req.password().isBlank()) {
            return ResponseEntity.status(401).body(Map.of("code", "AUTH_FAILED", "message", "账号或密码错误"));
        }
        Account account = accountService.authenticate(req.accountId(), req.password());
        if (account == null) {
            return ResponseEntity.status(401).body(Map.of("code", "AUTH_FAILED", "message", "账号或密码错误"));
        }
        // 防会话固定：先建新会话再写入身份
        HttpSession session = request.getSession(true);
        request.changeSessionId();
        session.setAttribute(AuthInterceptor.SESSION_ACCOUNT_ID, account.getAccountId());
        return ResponseEntity.ok(Map.of(
                "accountId", account.getAccountId(),
                "passwordChangeRequired", Boolean.TRUE.equals(account.isPasswordChangeRequired())));
    }

    @PostMapping("/logout")
    public Map<String, Object> logout(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null) {
            session.invalidate();
        }
        return Map.of("ok", true);
    }

    @GetMapping("/me")
    public Map<String, Object> me(HttpServletRequest request) {
        Account account = (Account) request.getAttribute(AuthInterceptor.REQUEST_ACCOUNT);
        // 开发免密会话已跳过首改门禁（AuthInterceptor），此处同步报告，避免前端又跳改密页
        boolean mustChange = Boolean.TRUE.equals(account.isPasswordChangeRequired())
                && !AuthInterceptor.isDevLogin(request);
        return Map.of(
                "accountId", account.getAccountId(),
                "passwordChangeRequired", mustChange);
    }

    @PostMapping("/change-password")
    @Transactional
    public Map<String, Object> changePassword(@RequestBody ChangePasswordRequest req, HttpServletRequest request) {
        Account sessionAccount = (Account) request.getAttribute(AuthInterceptor.REQUEST_ACCOUNT);
        // 拦截器事务已提交，传入实体已 detached；生成服务直接修改传入实体，
        // 写操作须在本事务内重新加载为 managed 实体才能持久化
        Account account = accountService.findByAccountId(sessionAccount.getAccountId());
        // 前置校验给中文错误（V1 旧密码错误 / V2 强度不足）；领域 Assert 仍作为兜底
        if (req.oldPassword() == null || !PasswordPolicy.matches(req.oldPassword(), account.getPasswordHash())) {
            throw ApiRejection.badRequest("OLD_PASSWORD_MISMATCH", "当前密码不正确");
        }
        if (req.newPassword() == null || !PasswordPolicy.isStrong(req.newPassword())) {
            throw ApiRejection.badRequest("WEAK_PASSWORD", "8-64 位，须同时包含字母和数字");
        }
        accountService.changePassword(account, req.oldPassword(), req.newPassword());
        return Map.of("ok", true, "passwordChangeRequired", false);
    }

    // 权限清单：UI 菜单/按钮显隐的唯一依据（架构文档 §4）
    @GetMapping("/permissions")
    @Transactional
    public Map<String, Object> permissions(HttpServletRequest request) {
        Account account = (Account) request.getAttribute(AuthInterceptor.REQUEST_ACCOUNT);
        List<String> codes = new ArrayList<>();
        for (Role role : rbacService.getRolesForAccount(account.getAccountId())) {
            if (Boolean.TRUE.equals(role.isDisabled())) {
                continue;
            }
            for (Grant grant : role.getGrants()) {
                if (Boolean.TRUE.equals(grant.isActive())) {
                    codes.add(grant.getAction().getResource().getCode() + ":" + grant.getAction().getCode());
                }
            }
        }
        return Map.of("permissions", codes);
    }
}