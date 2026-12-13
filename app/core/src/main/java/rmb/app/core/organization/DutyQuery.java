package rmb.app.core.organization;

import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import rmb.domain.organization.DutyAssignment;
import rmb.domain.organization.DutyAssignmentDAO;
import rmb.domain.organization.DutyCode;

/**
 * 流程职责目录及当前指定结果的共享只读查询。
 */
@Component
public class DutyQuery {

    public record DutyFact(String code, String label, String assigneeEmployeeId, String assigneeName,
            Date assignedAt) {
    }

    public record Result(List<DutyFact> items, int total) {
    }

    @Autowired
    private DutyAssignmentDAO dutyDAO;

    @Transactional(readOnly = true)
    public Result list() {
        Map<DutyCode, DutyAssignment> assignments = new HashMap<>();
        for (DutyAssignment assignment : dutyDAO.listAssignments()) {
            assignments.put(assignment.getCode(), assignment);
        }
        List<DutyFact> items = new ArrayList<>();
        for (DutyCode code : DutyCode.values()) {
            DutyAssignment assignment = assignments.get(code);
            items.add(new DutyFact(code.name(), labelOf(code),
                    assignment == null ? null : assignment.getAssignee().getEmployeeId(),
                    assignment == null ? null : assignment.getAssignee().getName(),
                    assignment == null ? null : assignment.getAssignedAt()));
        }
        return new Result(List.copyOf(items), items.size());
    }

    public static String labelOf(DutyCode code) {
        return switch (code) {
            case financeApproval -> "财务审批";
            case cashier -> "出纳";
        };
    }
}
