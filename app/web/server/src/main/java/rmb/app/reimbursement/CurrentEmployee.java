package rmb.app.reimbursement;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import edu.fudan.langlab.domain.security.User;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.common.ApiRejection;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeUser;

// 会话流程身份桥（REV-AC-07）：未绑定 EmployeeUser 的账号可登录但不能办理报销填报。
@Component
public class CurrentEmployee {

    @Autowired
    private SessionSystemUserService systemUserService;

    public Employee require() {
        User user = systemUserService.getCurrentUser();
        if (!(user instanceof EmployeeUser employeeUser) || employeeUser.getEmployee() == null) {
            throw ApiRejection.forbidden("EMPLOYEE_IDENTITY_REQUIRED",
                    "当前账号未绑定员工流程身份，不能办理报销填报");
        }
        return employeeUser.getEmployee();
    }
}
