package rmb.app.auth;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;

import rmb.domain.accessctl.AccountDAO;

// 权限点判定：人工会话与助手令牌两条入口共用同一份 @RequiresPermission 口径。
// 两条入口各自负责「身份怎么来」，这里只负责「该身份能不能办」，避免同一端点在
// 两个入口下给出不同结论。
@Component
public class PermissionGate {

    @Autowired
    private AccountDAO accountDAO;

    public boolean allows(String accountId, Object handler) {
        if (!(handler instanceof HandlerMethod handlerMethod)) {
            return true;
        }
        RequiresPermission permission = handlerMethod.getMethodAnnotation(RequiresPermission.class);
        if (permission == null) {
            return true;
        }
        return Boolean.TRUE.equals(
                accountDAO.isAllowed(accountId, permission.resource(), permission.action()));
    }
}
