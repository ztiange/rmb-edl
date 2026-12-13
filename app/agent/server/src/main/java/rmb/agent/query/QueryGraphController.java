package rmb.agent.query;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.graphql.data.method.annotation.Argument;
import org.springframework.graphql.data.method.annotation.BatchMapping;
import org.springframework.graphql.data.method.annotation.QueryMapping;
import org.springframework.stereotype.Controller;
import org.springframework.transaction.annotation.Transactional;

import rmb.app.core.accessctl.RoleQuery;
import rmb.app.core.organization.EmployeeQuery;
import rmb.app.core.query.FactQueryService;
import rmb.app.core.query.FactQueryService.DutyNode;
import rmb.app.core.query.FactQueryService.EmployeeNode;
import rmb.app.core.query.FactQueryService.GrantNode;
import rmb.app.core.query.FactQueryService.RoleNode;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;

/**
 * 泛化查询的 GraphQL 入口（TECH-20261213-01 P2）。
 *
 * 令牌与账号门禁在 AuthInterceptor；概念与关系授权在 QueryAccess 按
 * 可见性矩阵逐关系判定（管理查询须 management.read ∩ 对应 RBAC）。
 * to-many 关系用 @BatchMapping 整页批解析；本人查询目标只取令牌绑定账号。
 */
@Controller
public class QueryGraphController {

    public record EmployeePage(String asOf, int page, int size, int total, List<EmployeeNode> items) {
    }

    public record RolePage(String asOf, int page, int size, int total, List<RoleQuery.RoleFact> items) {
    }

    @Autowired
    private FactQueryService facts;

    @Autowired
    private QueryAccess access;

    @QueryMapping
    @RequiresAgentScope(AgentScopes.MANAGEMENT_READ)
    @Transactional(readOnly = true)
    public EmployeePage employees(@Argument String employeeId, @Argument String name, @Argument String status,
            @Argument Integer page, @Argument Integer size) {
        access.requireEmployeeManagement();
        EmployeeQuery.Page<EmployeeNode> result = facts.employees(employeeId, name, status,
                page == null ? 0 : page, size == null ? 20 : size);
        return new EmployeePage(Instant.now().toString(), result.page(), result.size(), result.total(),
                result.items());
    }

    @QueryMapping
    @RequiresAgentScope(AgentScopes.MANAGEMENT_READ)
    @Transactional(readOnly = true)
    public RolePage roles(@Argument String info, @Argument Integer page, @Argument Integer size) {
        access.requireRoleConfiguration();
        RoleQuery.Page result = facts.roles(info, page == null ? 0 : page, size == null ? 20 : size);
        return new RolePage(Instant.now().toString(), result.page(), result.size(), result.total(), result.items());
    }

    @QueryMapping
    @RequiresAgentScope(AgentScopes.MANAGEMENT_READ)
    @Transactional(readOnly = true)
    public List<DutyNode> duties() {
        access.requireDutyConfiguration();
        return facts.duties();
    }

    /** 本人授权角色（REV-QUERY-01）：基础 read 即可，目标账号取自令牌绑定。 */
    @QueryMapping
    @RequiresAgentScope(AgentScopes.READ)
    @Transactional(readOnly = true)
    public List<RoleNode> myRoles() {
        return facts.assignedRolesOfAccount(access.currentAccount());
    }

    /** 角色成员统计（QV-R8）：按员工去重、只计在职；停用角色单列并标注状态。 */
    @QueryMapping
    @RequiresAgentScope(AgentScopes.MANAGEMENT_READ)
    @Transactional(readOnly = true)
    public List<FactQueryService.RoleMemberCount> roleMemberCounts() {
        access.requireEmployeeRoleRelation();
        return facts.roleMemberCounts();
    }

    @BatchMapping(typeName = "Employee", field = "assignedRoles")
    @Transactional(readOnly = true)
    public Map<EmployeeNode, List<RoleNode>> assignedRoles(List<EmployeeNode> employees) {
        access.requireEmployeeRoleRelation();
        Map<String, List<RoleNode>> byId = facts.assignedRolesOf(
                employees.stream().map(EmployeeNode::employeeId).toList());
        return employees.stream().collect(Collectors.toMap(
                employee -> employee, employee -> byId.getOrDefault(employee.employeeId(), List.of())));
    }

    @BatchMapping(typeName = "Employee", field = "duties")
    @Transactional(readOnly = true)
    public Map<EmployeeNode, List<DutyNode>> employeeDuties(List<EmployeeNode> employees) {
        access.requireEmployeeDutyRelation();
        Map<String, List<DutyNode>> byId = facts.dutiesOf(
                employees.stream().map(EmployeeNode::employeeId).toList());
        return employees.stream().collect(Collectors.toMap(
                employee -> employee, employee -> byId.getOrDefault(employee.employeeId(), List.of())));
    }

    @BatchMapping(typeName = "Role", field = "members")
    @Transactional(readOnly = true)
    public Map<RoleQuery.RoleFact, List<EmployeeNode>> members(List<RoleQuery.RoleFact> roles) {
        access.requireEmployeeRoleRelation();
        Map<String, List<EmployeeNode>> byCode = facts.membersOf(
                roles.stream().map(RoleQuery.RoleFact::code).toList());
        return roles.stream().collect(Collectors.toMap(
                role -> role, role -> byCode.getOrDefault(role.code(), List.of())));
    }

    @BatchMapping(typeName = "Role", field = "grants")
    @Transactional(readOnly = true)
    public Map<RoleQuery.RoleFact, List<GrantNode>> grants(List<RoleQuery.RoleFact> roles) {
        access.requireRoleConfiguration();
        Map<String, List<GrantNode>> byCode = facts.grantsOf(
                roles.stream().map(RoleQuery.RoleFact::code).toList());
        return roles.stream().collect(Collectors.toMap(
                role -> role, role -> byCode.getOrDefault(role.code(), List.of())));
    }
}
