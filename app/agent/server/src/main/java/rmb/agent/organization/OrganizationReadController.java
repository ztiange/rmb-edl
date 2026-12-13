package rmb.agent.organization;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.core.organization.DutyQuery;
import rmb.app.core.organization.EmployeeQuery;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;

/**
 * 助手通道的组织管理只读 API。
 */
@RestController
@RequestMapping("/api/agent/organization")
public class OrganizationReadController {

    @Autowired
    private EmployeeQuery employeeQuery;

    @Autowired
    private DutyQuery dutyQuery;

    @GetMapping("/employees")
    @RequiresAgentScope(AgentScopes.MANAGEMENT_READ)
    @RequiresPermission(resource = Permissions.ORGANIZATION, action = Permissions.MANAGE_EMPLOYEE)
    @Transactional(readOnly = true)
    public OrganizationFacts.EmployeePage employees(@RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String employeeId,
            @RequestParam(required = false) String name,
            @RequestParam(required = false) String status) {
        EmployeeQuery.Page<EmployeeQuery.Summary> result = employeeQuery.summaries(
                new EmployeeQuery.Filter(employeeId, name, status), page, size);
        List<OrganizationFacts.EmployeeSummary> items = new ArrayList<>();
        for (EmployeeQuery.Summary employee : result.items()) {
            items.add(new OrganizationFacts.EmployeeSummary(employee.employeeId(), employee.name(),
                    employee.status(), employee.accountBound()));
        }
        return new OrganizationFacts.EmployeePage(Instant.now().toString(), result.page(), result.size(),
                result.total(), List.copyOf(items));
    }

    @GetMapping("/employees/{employeeId}")
    @RequiresAgentScope(AgentScopes.MANAGEMENT_READ)
    @RequiresPermission(resource = Permissions.ORGANIZATION, action = Permissions.MANAGE_EMPLOYEE)
    @Transactional(readOnly = true)
    public OrganizationFacts.EmployeeDetailResult employee(@PathVariable String employeeId) {
        EmployeeQuery.EmployeeFact employee = employeeQuery.detail(employeeId);
        List<OrganizationFacts.CostCenter> costCenters = new ArrayList<>();
        for (EmployeeQuery.CostCenterFact costCenter : employee.costCenters()) {
            costCenters.add(new OrganizationFacts.CostCenter(costCenter.code(), costCenter.name()));
        }
        OrganizationFacts.EmployeeDetail detail = new OrganizationFacts.EmployeeDetail(
                employee.employeeId(), employee.name(), employee.status(), employee.boundAccountId() != null,
                List.copyOf(costCenters));
        return new OrganizationFacts.EmployeeDetailResult(Instant.now().toString(), detail);
    }

    @GetMapping("/duties")
    @RequiresAgentScope(AgentScopes.MANAGEMENT_READ)
    @RequiresPermission(resource = Permissions.DUTY, action = Permissions.CONFIGURE_DUTY)
    @Transactional(readOnly = true)
    public OrganizationFacts.DutyList duties() {
        DutyQuery.Result result = dutyQuery.list();
        List<OrganizationFacts.Duty> items = new ArrayList<>();
        for (DutyQuery.DutyFact duty : result.items()) {
            items.add(new OrganizationFacts.Duty(duty.code(), duty.label(), duty.assigneeEmployeeId(),
                    duty.assigneeName(),
                    duty.assignedAt() == null ? null : duty.assignedAt().toInstant().toString()));
        }
        return new OrganizationFacts.DutyList(Instant.now().toString(), result.total(), List.copyOf(items));
    }
}
