package rmb.app.reimbursement;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.auth.SessionSystemUserService;
import rmb.domain.organization.Employee;

// 会话流程身份桥（REV-AC-11）：未绑定员工的账号可登录但不能办理报销填报。
@Component
public class CurrentEmployee {

    @Autowired
    private SessionSystemUserService systemUserService;

    public Employee require() {
        return systemUserService.requireEmployee("当前账号未绑定员工流程身份，不能办理报销填报");
    }
}
