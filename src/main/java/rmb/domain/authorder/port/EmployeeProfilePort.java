package rmb.domain.authorder.port;

import java.util.Collection;

// 组织与人员主数据端口：本模块不建组织实体。
// 费用归属由员工在申请材料中选定，端口只提供本人可选的候选范围；收款账号按工号取事实。
// 只读接口；取不到返回 null 或空集合，由调用方决定阻断口径。
public interface EmployeeProfilePort {

    Collection<String> costCentersOf(String employeeId);

    String payeeAccountOf(String employeeId);
}