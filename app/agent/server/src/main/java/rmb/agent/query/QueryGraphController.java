package rmb.agent.query;

import java.util.ArrayList;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.graphql.data.method.annotation.Argument;
import org.springframework.graphql.data.method.annotation.QueryMapping;
import org.springframework.graphql.data.method.annotation.SchemaMapping;
import org.springframework.stereotype.Controller;
import org.springframework.transaction.annotation.Transactional;

import edu.fudan.mylang.pf.IObjectFactory;
import edu.fudan.mylang.pf.IParameterizedQuery;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.common.ApiRejection;
import rmb.app.core.organization.EmployeeQuery;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.accessctl.RoleAssignment;
import rmb.domain.accessctl.integration.EmployeeAccounts;
import rmb.domain.organization.EmployeeDAO;

/**
 * 泛化查询 spike（TECH-20261213-01 P1）：employees → assignedRoles 最小链路。
 *
 * 门禁沿用 AuthInterceptor（令牌 + management.read + 根查询 RBAC）；
 * assignedRoles 的关系级授权在本 DataFetcher 内判定（accessctl:configure）。
 * 本人查询入口、通用关系鉴权与错误分类归 P2，按可见性矩阵实现。
 */
@Controller
public class QueryGraphController {

    public record EmployeeNode(String employeeId, String name, String status) {
    }

    public record RoleNode(String code, String name, String status) {
    }

    @Autowired
    private EmployeeQuery employeeQuery;

    @Autowired
    private EmployeeAccounts employeeAccounts;

    @Autowired
    private EmployeeDAO employeeDAO;

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private IObjectFactory objectFactory;

    @QueryMapping
    @RequiresAgentScope(AgentScopes.MANAGEMENT_READ)
    @RequiresPermission(resource = Permissions.ORGANIZATION, action = Permissions.MANAGE_EMPLOYEE)
    @Transactional(readOnly = true)
    public List<EmployeeNode> employees(@Argument String name) {
        EmployeeQuery.Page<EmployeeQuery.Summary> page = employeeQuery.summaries(
                new EmployeeQuery.Filter(null, name, null), 0, 100);
        List<EmployeeNode> nodes = new ArrayList<>();
        for (EmployeeQuery.Summary summary : page.items()) {
            nodes.add(new EmployeeNode(summary.employeeId(), summary.name(), summary.status()));
        }
        return List.copyOf(nodes);
    }

    @SchemaMapping(typeName = "Employee", field = "assignedRoles")
    @Transactional(readOnly = true)
    public List<RoleNode> assignedRoles(EmployeeNode employee) {
        if (!Boolean.TRUE.equals(accountDAO.isAllowed(systemUserService.currentAccountId(),
                Permissions.ACCESSCTL, Permissions.CONFIGURE))) {
            throw ApiRejection.forbidden("FORBIDDEN", "无此操作权限");
        }
        Account account = employeeAccounts.accountOf(employeeDAO.findByEmployeeId(employee.employeeId()));
        if (account == null) {
            return List.of();
        }
        IParameterizedQuery<RoleAssignment> query = objectFactory.createGenericQuery(RoleAssignment.class,
                "select ra from rmb.domain.accessctl.RoleAssignment as ra where ra.account = (:account) "
                        + "order by ra.role.code asc");
        query.setParameter("account", account);
        List<RoleNode> roles = new ArrayList<>();
        for (RoleAssignment assignment : query.list()) {
            roles.add(new RoleNode(assignment.getRole().getCode(), assignment.getRole().getName(),
                    Boolean.TRUE.equals(assignment.getRole().isDisabled()) ? "disabled" : "active"));
        }
        return List.copyOf(roles);
    }
}
