package rmb.app.organization;

import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.common.ApiRejection;
import rmb.domain.organization.DutyAssignment;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.DutyConfigurationService;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeCriteria;

// 流程职责配置（步骤 5，UC-11-05、REV-ORG-08）：两个职责码由代码声明，管理员为每个职责指定一名员工。
// 指定只回答「谁来做」，不赋业务动作通行权；配置权限独立于任何业务办理权限。
@RestController
@RequestMapping("/api/organization/duties")
public class DutyConfigurationController {

    private static final int MAX_CANDIDATES = 50;

    public record AssignRequest(String employeeId) {
    }

    public record DutyDto(String code, String label, String assigneeEmployeeId, String assigneeName,
            Date assignedAt) {
    }

    public record EmployeeCandidateDto(String employeeId, String name) {
    }

    @Autowired
    private DutyConfigurationService dutyService;

    @Autowired
    private IObjectFactory objectFactory;

    // 职责目录 + 当前指定：目录按代码声明的职责码展开，未指定的职责指派人为空（不兜底）
    @GetMapping
    @RequiresPermission(resource = Permissions.DUTY, action = Permissions.CONFIGURE_DUTY)
    @Transactional(readOnly = true)
    public Map<String, Object> list() {
        Map<DutyCode, DutyAssignment> assignments = new HashMap<>();
        for (DutyAssignment assignment : dutyService.assignments()) {
            assignments.put(assignment.getCode(), assignment);
        }
        List<DutyDto> items = new ArrayList<>();
        for (DutyCode code : DutyCode.values()) {
            DutyAssignment assignment = assignments.get(code);
            items.add(new DutyDto(code.name(), labelOf(code),
                    assignment == null ? null : assignment.getAssignee().getEmployeeId(),
                    assignment == null ? null : assignment.getAssignee().getName(),
                    assignment == null ? null : assignment.getAssignedAt()));
        }
        return Map.of("items", items, "total", items.size());
    }

    // 在职员工候选：规模小时按姓名模糊筛选后取前若干名，仅用于选择指定对象
    @GetMapping("/employees")
    @RequiresPermission(resource = Permissions.DUTY, action = Permissions.CONFIGURE_DUTY)
    @Transactional(readOnly = true)
    public Map<String, Object> candidates(@RequestParam(required = false) String name) {
        EmployeeCriteria criteria = objectFactory.createQueryCriteria(EmployeeCriteria.class);
        if (name != null && !name.isBlank()) {
            criteria.setName("%" + name.trim() + "%");
        }
        criteria.setLimit(MAX_CANDIDATES);
        List<EmployeeCandidateDto> items = new ArrayList<>();
        for (Employee employee : criteria.list()) {
            if (Boolean.TRUE.equals(employee.isOnjob())) {
                items.add(new EmployeeCandidateDto(employee.getEmployeeId(), employee.getName()));
            }
        }
        return Map.of("items", items, "total", items.size());
    }

    // 为职责指定员工：已有指定时替换，同一员工重复指定幂等（UC-11-05 V1–V3）；在办任务不改派
    @PutMapping("/{code}")
    @RequiresPermission(resource = Permissions.DUTY, action = Permissions.CONFIGURE_DUTY)
    @Transactional
    public DutyDto assign(@PathVariable String code, @RequestBody AssignRequest req) {
        DutyCode dutyCode = parseCode(code);
        String employeeId = req == null || req.employeeId() == null ? "" : req.employeeId().trim();
        if (employeeId.isEmpty()) {
            throw ApiRejection.badRequest("EMPLOYEE_ID_REQUIRED", "请选择负责员工");
        }
        DutyAssignment assignment = dutyService.assign(dutyCode, employeeId);
        return new DutyDto(dutyCode.name(), labelOf(dutyCode),
                assignment.getAssignee().getEmployeeId(), assignment.getAssignee().getName(),
                assignment.getAssignedAt());
    }

    // 职责码固定随版本声明，运行期不增删：未知码按不存在处理
    private DutyCode parseCode(String code) {
        for (DutyCode candidate : DutyCode.values()) {
            if (candidate.name().equals(code)) {
                return candidate;
            }
        }
        throw ApiRejection.notFound("DUTY_CODE_NOT_FOUND", "流程职责不存在");
    }

    private String labelOf(DutyCode code) {
        return switch (code) {
            case financeApproval -> "财务审批";
            case cashier -> "出纳";
        };
    }
}
