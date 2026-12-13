package rmb.agent.query;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.auth.Permissions;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.common.ApiRejection;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;

/**
 * 泛化查询的关系级授权（REV-QUERY-01、查询可见性矩阵 QV-R3）。
 *
 * 令牌与账号有效性由 AuthInterceptor 把门；这里按概念权限逐关系判定，
 * 跨概念关系取交集。本人查询只允许读令牌绑定账号，不接受参数指定目标。
 */
@Component
public class QueryAccess {

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private SessionSystemUserService systemUserService;

    public void requireEmployeeManagement() {
        require(Permissions.ORGANIZATION, Permissions.MANAGE_EMPLOYEE);
    }

    public void requireRoleConfiguration() {
        require(Permissions.ACCESSCTL, Permissions.CONFIGURE);
    }

    public void requireDutyConfiguration() {
        require(Permissions.DUTY, Permissions.CONFIGURE_DUTY);
    }

    /** 员工 ↔ 角色关系：两端概念权限的交集。 */
    public void requireEmployeeRoleRelation() {
        requireEmployeeManagement();
        requireRoleConfiguration();
    }

    /** 员工 ↔ 职责关系：两端概念权限的交集。 */
    public void requireEmployeeDutyRelation() {
        requireEmployeeManagement();
        requireDutyConfiguration();
    }

    /** 当前请求代表的账号；本人查询的目标只能取自这里（QV-R2）。 */
    public Account currentAccount() {
        String accountId = systemUserService.currentAccountId();
        Account account = accountId == null ? null : accountDAO.findByAccountId(accountId);
        if (account == null) {
            throw ApiRejection.forbidden("FORBIDDEN", "无此操作权限");
        }
        return account;
    }

    private void require(String resource, String action) {
        String accountId = systemUserService.currentAccountId();
        if (accountId == null || !Boolean.TRUE.equals(accountDAO.isAllowed(accountId, resource, action))) {
            throw ApiRejection.forbidden("FORBIDDEN", "无此操作权限");
        }
    }
}
