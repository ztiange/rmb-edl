package rmb.agent.channel;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.auth.SessionSystemUserService;
import rmb.app.core.authorder.AdvanceApplicationCommands;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.organization.Employee;

/**
 * 「当前请求代表谁」的唯一解析点。
 *
 * 身份只来自令牌（由拦截器放进请求属性），不来自请求参数：助手不能通过换个 id
 * 冒充别人。归属判定与页面通道共用同一份实现，避免两个入口对「是不是本人」给出不同答案。
 */
@Component
public class Subjects {

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private AdvanceApplicationCommands applicationCommands;

    public String accountId() {
        return systemUserService.currentAccountId();
    }

    // 员工流程身份：未绑定 EmployeeUser 的账号可以登录，但不能办需要流程身份的事
    public Employee requireEmployee() {
        return systemUserService.requireEmployee();
    }

    // 本人备用金申请；他人或非备用金类别一律按不存在处理
    public ExpenseApplication ownApplication(long id) {
        return applicationCommands.requireOwn(id, requireEmployee());
    }
}
