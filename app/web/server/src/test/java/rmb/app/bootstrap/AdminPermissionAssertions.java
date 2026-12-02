package rmb.app.bootstrap;

import java.util.ArrayList;
import java.util.List;

import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.Grant;
import rmb.domain.accessctl.Role;

/** 管理员权限的断言工具：管理侧全给、业务侧一项都不给（REV-AC-10）。 */
final class AdminPermissionAssertions {

    /** 管理侧权限点全集：分属「权限管理员 / 组织管理员 / 流程职责管理员」三个角色。 */
    static final List<String> MANAGEMENT_PERMISSIONS = List.of(
            "accessctl:configure",
            "accessctl:manageAccount",
            "accessctl:bindIdentity",
            "organization:manageEmployee",
            "duty:configureDuty");

    /** 业务权限点：管理员一个都不能有（审批与经办必须落在具体员工身上）。 */
    static final List<String> BUSINESS_PERMISSIONS = List.of(
            "authorder:applyAdvance",
            "authorder:approveAdvance",
            "authorder:registerDirect",
            "authorder:settleAdvance",
            "authorder:settleAdvanceAny",
            "reimbursement:fileDirect",
            "reimbursement:fileAdvance",
            "reimbursement:approveFiling",
            "fundexecution:handleArrangement",
            "fundexecution:importStatements",
            "fundexecution:releaseMatch");

    private AdminPermissionAssertions() {
    }

    static List<String> permissionsOf(Account account) {
        List<String> codes = new ArrayList<>();
        for (Role role : account.roles()) {
            if (Boolean.TRUE.equals(role.isDisabled())) {
                continue;
            }
            for (Grant grant : role.getGrants()) {
                if (Boolean.TRUE.equals(grant.isActive())) {
                    codes.add(grant.getAction().getResource().getCode() + ":" + grant.getAction().getCode());
                }
            }
        }
        return codes;
    }
}
