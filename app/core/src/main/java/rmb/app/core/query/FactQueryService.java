package rmb.app.core.query;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import edu.fudan.mylang.pf.IObjectFactory;
import edu.fudan.mylang.pf.IParameterizedQuery;
import rmb.app.common.ApiRejection;
import rmb.app.core.accessctl.RoleQuery;
import rmb.app.core.organization.DutyQuery;
import rmb.app.core.organization.EmployeeQuery;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.Role;
import rmb.domain.accessctl.RoleAssignment;
import rmb.domain.accessctl.RoleDAO;
import rmb.domain.accessctl.integration.EmployeeAccounts;
import rmb.domain.organization.DutyAssignment;
import rmb.domain.organization.DutyAssignmentDAO;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeDAO;

/**
 * 泛化查询的共享关系查询服务（TECH-20261213-01 P2）。
 *
 * 只读事实，不做授权：谁能看什么由调用通道按查询可见性矩阵裁决
 * （REV-QUERY-01），本服务保证两端口径一致。角色分配披露全集并
 * 携带角色状态（REV-QUERY-02），不复用过滤停用角色的 Account.roles()。
 * to-many 关系按批解析（一次查询取整页），避免逐行 N+1。
 */
@Component
public class FactQueryService {

    public record EmployeeNode(String employeeId, String name, String status, boolean accountBound) {
    }

    public record RoleNode(String code, String name, String status) {
    }

    public record GrantNode(String resourceCode, String resourceName, String actionCode, String actionName,
            String status) {
    }

    public record DutyNode(String code, String label, String assigneeEmployeeId, String assigneeName,
            String assignedAt) {
    }

    public record RoleMemberCount(String roleCode, String roleName, String roleStatus, int onjobEmployeeCount) {
    }

    @Autowired
    private EmployeeQuery employeeQuery;

    @Autowired
    private RoleQuery roleQuery;

    @Autowired
    private DutyQuery dutyQuery;

    @Autowired
    private EmployeeDAO employeeDAO;

    @Autowired
    private RoleDAO roleDAO;

    @Autowired
    private DutyAssignmentDAO dutyDAO;

    @Autowired
    private EmployeeAccounts employeeAccounts;

    @Autowired
    private IObjectFactory objectFactory;

    @Transactional(readOnly = true)
    public EmployeeQuery.Page<EmployeeNode> employees(String employeeId, String name, String status,
            int page, int size) {
        EmployeeQuery.Page<EmployeeQuery.Summary> source = employeeQuery.summaries(
                new EmployeeQuery.Filter(employeeId, name, status), page, size);
        List<EmployeeNode> items = new ArrayList<>();
        for (EmployeeQuery.Summary summary : source.items()) {
            items.add(new EmployeeNode(summary.employeeId(), summary.name(), summary.status(),
                    summary.accountBound()));
        }
        return new EmployeeQuery.Page<>(List.copyOf(items), source.total(), source.page(), source.size());
    }

    @Transactional(readOnly = true)
    public RoleQuery.Page roles(String info, int page, int size) {
        return roleQuery.list(info, page, size);
    }

    @Transactional(readOnly = true)
    public List<DutyNode> duties() {
        List<DutyNode> items = new ArrayList<>();
        for (DutyQuery.DutyFact fact : dutyQuery.list().items()) {
            items.add(new DutyNode(fact.code(), fact.label(), fact.assigneeEmployeeId(), fact.assigneeName(),
                    fact.assignedAt() == null ? null : fact.assignedAt().toInstant().toString()));
        }
        return List.copyOf(items);
    }

    /** 员工 → 已分配角色（含停用，标注状态）；未绑定账号返回空列表，由调用方区分「未绑定」。 */
    @Transactional(readOnly = true)
    public Map<String, List<RoleNode>> assignedRolesOf(List<String> employeeIds) {
        Map<String, Account> accounts = new LinkedHashMap<>();
        for (String employeeId : employeeIds) {
            Employee employee = employeeDAO.findByEmployeeId(employeeId);
            Account account = employee == null ? null : employeeAccounts.accountOf(employee);
            if (account != null) {
                accounts.put(employeeId, account);
            }
        }
        Map<String, List<RoleNode>> result = new HashMap<>();
        for (String employeeId : employeeIds) {
            result.put(employeeId, new ArrayList<>());
        }
        if (accounts.isEmpty()) {
            return result;
        }
        IParameterizedQuery<RoleAssignment> query = objectFactory.createGenericQuery(RoleAssignment.class,
                "select ra from rmb.domain.accessctl.RoleAssignment as ra where ra.account in (:accounts) "
                        + "order by ra.account.accountId asc, ra.role.code asc");
        query.setParameter("accounts", List.copyOf(accounts.values()));
        Map<Account, String> employeeByAccount = new HashMap<>();
        accounts.forEach((employeeId, account) -> employeeByAccount.put(account, employeeId));
        for (RoleAssignment assignment : query.list()) {
            String employeeId = employeeByAccount.get(assignment.getAccount());
            if (employeeId != null) {
                result.get(employeeId).add(roleNode(assignment.getRole()));
            }
        }
        return result;
    }

    /** 角色 → 成员员工（反向）；保留离职员工，与员工档案保留可查一致。 */
    @Transactional(readOnly = true)
    public Map<String, List<EmployeeNode>> membersOf(List<String> roleCodes) {
        Map<String, List<EmployeeNode>> result = new HashMap<>();
        Map<String, Role> roles = new LinkedHashMap<>();
        for (String code : roleCodes) {
            result.put(code, new ArrayList<>());
            Role role = roleDAO.findByCode(code);
            if (role == null) {
                throw ApiRejection.notFound("ROLE_NOT_FOUND", "角色不存在");
            }
            roles.put(code, role);
        }
        if (roles.isEmpty()) {
            return result;
        }
        IParameterizedQuery<RoleAssignment> query = objectFactory.createGenericQuery(RoleAssignment.class,
                "select ra from rmb.domain.accessctl.RoleAssignment as ra where ra.role in (:roles) "
                        + "order by ra.role.code asc, ra.account.accountId asc");
        query.setParameter("roles", List.copyOf(roles.values()));
        Map<Role, String> codeByRole = new HashMap<>();
        roles.forEach((code, role) -> codeByRole.put(role, code));
        for (RoleAssignment assignment : query.list()) {
            String code = codeByRole.get(assignment.getRole());
            Employee employee = employeeAccounts.employeeOf(assignment.getAccount());
            if (code != null && employee != null) {
                result.get(code).add(new EmployeeNode(employee.getEmployeeId(), employee.getName(),
                        Boolean.TRUE.equals(employee.isResigned()) ? "resigned" : "onjob", true));
            }
        }
        return result;
    }

    /** 角色 → 授权项；沿用 RoleQuery 的排序与状态口径。 */
    @Transactional(readOnly = true)
    public Map<String, List<GrantNode>> grantsOf(List<String> roleCodes) {
        Map<String, List<GrantNode>> result = new HashMap<>();
        for (String code : roleCodes) {
            List<GrantNode> grants = new ArrayList<>();
            for (RoleQuery.GrantFact fact : roleQuery.detail(code).grants()) {
                grants.add(new GrantNode(fact.resourceCode(), fact.resourceName(), fact.actionCode(),
                        fact.actionName(), fact.status()));
            }
            result.put(code, List.copyOf(grants));
        }
        return result;
    }

    /** 员工 → 承担的流程职责；未指定任何职责返回空列表。 */
    @Transactional(readOnly = true)
    public Map<String, List<DutyNode>> dutiesOf(List<String> employeeIds) {
        Map<String, List<DutyNode>> result = new HashMap<>();
        for (String employeeId : employeeIds) {
            result.put(employeeId, new ArrayList<>());
        }
        for (DutyAssignment assignment : dutyDAO.listAssignments()) {
            String employeeId = assignment.getAssignee().getEmployeeId();
            if (result.containsKey(employeeId)) {
                result.get(employeeId).add(new DutyNode(assignment.getCode().name(),
                        DutyQuery.labelOf(assignment.getCode()), employeeId,
                        assignment.getAssignee().getName(),
                        assignment.getAssignedAt() == null ? null
                                : assignment.getAssignedAt().toInstant().toString()));
            }
        }
        result.replaceAll((employeeId, items) -> {
            items.sort(Comparator.comparing(DutyNode::code));
            return List.copyOf(items);
        });
        return result;
    }

    /** 本人授权角色：目标账号由调用方从令牌绑定取得，本方法只按账号读分配全集。 */
    /** 角色成员统计（QV-R8）：按员工去重、只计在职；停用角色单列并标注状态。 */
    @Transactional(readOnly = true)
    public List<RoleMemberCount> roleMemberCounts() {
        Map<Role, java.util.Set<String>> onjobByRole = new LinkedHashMap<>();
        List<Role> ordered = new ArrayList<>();
        for (Role role : objectFactory.createQueryCriteria(rmb.domain.accessctl.RoleCriteria.class).list()) {
            ordered.add(role);
            onjobByRole.put(role, new java.util.HashSet<>());
        }
        ordered.sort(Comparator.comparing(Role::getCode));
        IParameterizedQuery<RoleAssignment> query = objectFactory.createGenericQuery(RoleAssignment.class,
                "select ra from rmb.domain.accessctl.RoleAssignment as ra");
        for (RoleAssignment assignment : query.list()) {
            Employee employee = employeeAccounts.employeeOf(assignment.getAccount());
            if (employee != null && Boolean.TRUE.equals(employee.isOnjob())
                    && onjobByRole.containsKey(assignment.getRole())) {
                onjobByRole.get(assignment.getRole()).add(employee.getEmployeeId());
            }
        }
        List<RoleMemberCount> counts = new ArrayList<>();
        for (Role role : ordered) {
            counts.add(new RoleMemberCount(role.getCode(), role.getName(), RoleQuery.statusOf(role),
                    onjobByRole.get(role).size()));
        }
        return List.copyOf(counts);
    }

    @Transactional(readOnly = true)
    public List<RoleNode> assignedRolesOfAccount(Account account) {
        if (account == null) {
            return List.of();
        }
        IParameterizedQuery<RoleAssignment> query = objectFactory.createGenericQuery(RoleAssignment.class,
                "select ra from rmb.domain.accessctl.RoleAssignment as ra where ra.account = (:account) "
                        + "order by ra.role.code asc");
        query.setParameter("account", account);
        List<RoleNode> roles = new ArrayList<>();
        for (RoleAssignment assignment : query.list()) {
            roles.add(roleNode(assignment.getRole()));
        }
        return List.copyOf(roles);
    }

    private static RoleNode roleNode(Role role) {
        return new RoleNode(role.getCode(), role.getName(), RoleQuery.statusOf(role));
    }
}
