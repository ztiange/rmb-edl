package rmb.domain.authorder.port;

// 组织与人员主数据端口：本模块不建组织实体。
// 收款账户按工号从外部系统取得，由调用方复制为申请方案快照。
// 费用归属候选不在此端口：成本中心目录与员工可选范围归外部成本中心系统（REV-ORG-05）。
// 只读接口；取不到返回 null，由调用方决定阻断口径。
public interface EmployeeProfilePort {

    EmployeeReceivingAccount receivingAccountOf(String employeeId);
}
