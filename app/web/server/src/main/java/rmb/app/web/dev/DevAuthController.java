package rmb.app.web.dev;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.mylang.pf.IObjectFactory;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import rmb.app.web.auth.AuthInterceptor;
import rmb.app.common.ApiRejection;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountCriteria;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.accessctl.integration.EmployeeAccounts;
import rmb.domain.organization.Employee;

// 开发环境免密快捷登录：走查需反复切换角色，口令仍受 UC-11/UC-12 强度与首改规则约束；
// 本端点只在 !prod 且 app.dev.quick-login 开启时装配，直接以账号建立会话并跳过「待首改」门禁，
// 不改账号状态与密码。生产 profile 不装配，故生产不可达。
@RestController
@RequestMapping("/api/auth/dev")
@Profile("!prod")
@ConditionalOnProperty(name = "app.dev.quick-login", havingValue = "true", matchIfMissing = true)
public class DevAuthController {

    public record DevLoginRequest(String accountId) {
    }

    public record DevAccountDto(String accountId, String employeeName) {
    }

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private EmployeeAccounts employeeAccounts;

    @Autowired
    private IObjectFactory objectFactory;

    // 登录页据此决定是否展示快捷登录区；生产端点不存在，前端区域随之隐藏。
    @GetMapping("/accounts")
    @Transactional(readOnly = true)
    public Map<String, Object> accounts() {
        AccountCriteria criteria = objectFactory.createQueryCriteria(AccountCriteria.class);
        criteria.addASC("accountId");
        criteria.setLimit(100);
        List<DevAccountDto> items = new ArrayList<>();
        for (Account account : criteria.list()) {
            if (Boolean.TRUE.equals(account.isInactive()) || Boolean.TRUE.equals(account.isTerminated())) {
                continue;
            }
            Employee employee = employeeAccounts.employeeOf(account);
            items.add(new DevAccountDto(account.getAccountId(), employee == null ? null : employee.getName()));
        }
        return Map.of("items", items);
    }

    // 与 /api/auth/login 相同的会话建立方式（防会话固定：先建新会话再写身份）。
    // 该路径被排除在 AuthInterceptor 之外，CSRF 防线在此显式校验。
    @PostMapping("/login")
    @Transactional(readOnly = true)
    public ResponseEntity<?> login(@RequestBody DevLoginRequest req, HttpServletRequest request) {
        if (request.getHeader("X-Requested-With") == null) {
            throw ApiRejection.forbidden("CSRF_REJECTED", "缺少 X-Requested-With 请求头");
        }
        String accountId = req.accountId() == null ? "" : req.accountId().trim();
        Account account = accountId.isEmpty() ? null : accountDAO.findByAccountId(accountId);
        if (account == null || Boolean.TRUE.equals(account.isInactive())
                || Boolean.TRUE.equals(account.isTerminated())) {
            throw ApiRejection.badRequest("ACCOUNT_NOT_LOGINABLE", "账号不存在、已停用或已终止");
        }
        HttpSession session = request.getSession(true);
        request.changeSessionId();
        session.setAttribute(AuthInterceptor.SESSION_ACCOUNT_ID, account.getAccountId());
        session.setAttribute(AuthInterceptor.SESSION_DEV_LOGIN, Boolean.TRUE);
        return ResponseEntity.ok(Map.of(
                "accountId", account.getAccountId(),
                "passwordChangeRequired", false));
    }
}
