package rmb.app.auth;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import edu.fudan.langlab.domain.organization.Party;
import edu.fudan.langlab.domain.security.ISystemUserService;
import edu.fudan.langlab.domain.security.User;
import edu.fudan.langlab.domain.workflow.CurrentWorkflowParticipant;
import edu.fudan.langlab.domain.workflow.WorkflowParticipantRef;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import rmb.app.common.ApiRejection;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.accessctl.integration.EmployeeAccounts;
import rmb.domain.organization.Employee;
import rmb.domain.organization.integration.WorkflowParticipantFromEmployee;

// 从浏览器会话或助手请求解析账号与员工，供业务门禁、待办查询和活动留痕共用。
@Service
public class SessionSystemUserService implements CurrentWorkflowParticipant, ISystemUserService {

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private EmployeeAccounts employeeAccounts;

    @Transactional(readOnly = true)
    public Employee currentEmployee() {
        String accountId = currentAccountId();
        if (accountId == null) {
            return null;
        }
        Account account = accountDAO.findByAccountId(accountId);
        return employeeAccounts.employeeOf(account);
    }

    @Override
    @Transactional(readOnly = true)
    public WorkflowParticipantRef getCurrentParticipant() {
        Employee employee = currentEmployee();
        return employee == null ? null : WorkflowParticipantFromEmployee.toRef(employee);
    }

    // 平台活动日志仍按 ISystemUserService 取登录标识；流程参与者身份走 CurrentWorkflowParticipant。
    @Override
    @Transactional(readOnly = true)
    public User getCurrentUser() {
        String accountId = currentAccountId();
        return accountId == null ? null : new User(accountId);
    }

    @Override
    public void setCurrentUser(User user) {
        // 会话写入归登录控制器（键为 accountId），平台无 setCurrentUser 调用点。
    }

    @Override
    public Party getCurrentUserAsParty() {
        return null;
    }

    @Override
    public void logout() {
        // 会话失效归登录控制器，平台无 logout 调用点。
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

    @Transactional(readOnly = true)
    public Employee requireEmployee() {
        return requireEmployee("当前账号未绑定员工流程身份");
    }

    @Transactional(readOnly = true)
    public Employee requireEmployee(String message) {
        Employee employee = currentEmployee();
        if (employee == null) {
            throw ApiRejection.forbidden("EMPLOYEE_IDENTITY_REQUIRED", message);
        }
        return employee;
    }
}
