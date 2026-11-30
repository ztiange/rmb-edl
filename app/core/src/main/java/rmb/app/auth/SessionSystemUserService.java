package rmb.app.auth;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import edu.fudan.langlab.domain.organization.Party;
import edu.fudan.langlab.domain.security.ISystemUserService;
import edu.fudan.langlab.domain.security.User;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import rmb.app.common.ApiRejection;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeUser;
import rmb.domain.organization.ProcessActorDAO;

// 会话身份桥（REV-AC-07）：会话 accountId → Account → 可选绑定的 EmployeeUser；
// getCurrentUserAsParty 经 user.employee → ProcessActor（首次流程参与时建立，归属组织模块）。
// 未绑定账号的流程身份为空：可登录、可办有权限的业务，但不能成为流程参与者。
// 平台当前唯一活消费点是 ProcessManager.createActivity 的 executer 留痕。
@Service
public class SessionSystemUserService implements ISystemUserService {

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private ProcessActorDAO processActorDAO;

    @Override
    @Transactional(readOnly = true)
    public User getCurrentUser() {
        String accountId = currentAccountId();
        if (accountId == null) {
            return null;
        }
        // 在当前事务内重查账号，避免使用拦截器加载的游离实体触发懒加载
        Account account = accountDAO.findByAccountId(accountId);
        return account == null ? null : account.getUser();
    }

    @Override
    @Transactional(readOnly = true)
    public Party getCurrentUserAsParty() {
        User user = getCurrentUser();
        if (!(user instanceof EmployeeUser employeeUser)) {
            return null;
        }
        return processActorDAO.findByEmployee(employeeUser.getEmployee());
    }

    @Override
    public void setCurrentUser(User user) {
        // 会话写入归 AuthController（键为 accountId）；平台无 setCurrentUser 调用点
    }

    @Override
    public void logout() {
        // 会话失效归 AuthController.logout；平台无 logout 调用点
    }

    // 会话账号标识：权限判定的入参口径（RBAC 以 accountId 授权），业务留痕不取此值。
    // 助手令牌入口没有会话，身份由 AgentAuthInterceptor 校验令牌后放进请求属性；
    // 两个来源都只回答「当前请求代表哪个账号」，权限判定仍在 PermissionGate 统一执行。
    public String currentAccountId() {
        // 非请求线程（定时 / 批处理）没有会话 → 身份为空
        if (!(RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs)) {
            return null;
        }
        HttpServletRequest request = attrs.getRequest();
        HttpSession session = request.getSession(false);
        String fromSession = session == null ? null
                : (String) session.getAttribute(RequestAttributes.SESSION_ACCOUNT_ID);
        if (fromSession != null) {
            return fromSession;
        }
        Object account = request.getAttribute(RequestAttributes.ACCOUNT);
        return account instanceof Account value ? value.getAccountId() : null;
    }

    // 员工流程身份：未绑定 EmployeeUser 的账号可登录、可办有权限的业务，但不能成为流程参与者（REV-AC-07）。
    @Transactional(readOnly = true)
    public Employee requireEmployee() {
        User user = getCurrentUser();
        if (!(user instanceof EmployeeUser employeeUser) || employeeUser.getEmployee() == null) {
            throw ApiRejection.forbidden("EMPLOYEE_IDENTITY_REQUIRED", "当前账号未绑定员工流程身份");
        }
        return employeeUser.getEmployee();
    }
}