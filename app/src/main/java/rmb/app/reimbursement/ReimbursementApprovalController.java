package rmb.app.reimbursement;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.langlab.domain.security.User;
import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.common.ApiRejection;
import rmb.domain.organization.DutyAssignment;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.DutyConfigurationService;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeUser;
import rmb.domain.reimbursement.ReimbursementApproval;
import rmb.domain.reimbursement.ReimbursementApprovalService;
import rmb.domain.reimbursement.ReimbursementOrder;

// 报销审批工作台（步骤 11，UC-02-02 步骤 5–6、REV-EXP-47）：
// 每个提交轮次对应一个系统流程实例，按「财务审批」职责解析当前员工负责的待办。
// 整单批准即公司认账（领域批准事件编排认账、预算与补付），驳回回同一报销单草稿；
// 不支持调整核准金额。审批权限由 approveFiling 门禁，职责指定不赋权（REV-ORG-08）。
@RestController
@RequestMapping("/api/reimbursement/approvals")
public class ReimbursementApprovalController {

    public record DecisionRequest(String comment) {
    }

    public record PendingApprovalDto(Long id, Long filingId, String applicantId, String applicantName,
            String purpose, String costCenter, String costCenterName,
            BigDecimal amount, String currency, Integer roundNo, String dutyCode, String dutyLabel,
            Date submittedAt, String outcome) {
    }

    @Autowired
    private ReimbursementApprovalService approvalService;

    @Autowired
    private DutyConfigurationService dutyService;

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private IObjectFactory objectFactory;

    @GetMapping
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.APPROVE_FILING)
    @Transactional(readOnly = true)
    public Map<String, Object> list() {
        Employee employee = currentEmployee();
        Map<DutyCode, Employee> assignees = assignees();
        List<PendingApprovalDto> items = new ArrayList<>();
        for (ReimbursementApproval approval : approvalService.pendingApprovals()) {
            Employee assignee = assignees.get(approval.getDutyCode());
            if (assignee != null && Objects.equals(assignee.getId(), employee.getId())) {
                items.add(toDto(approval));
            }
        }
        return Map.of("items", items, "total", items.size());
    }

    @GetMapping("/{id}")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.APPROVE_FILING)
    @Transactional(readOnly = true)
    public PendingApprovalDto detail(@PathVariable long id) {
        return toDto(requireAssigned(id, currentEmployee()));
    }

    @PostMapping("/{id}/approve")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.APPROVE_FILING)
    @Transactional
    public PendingApprovalDto approve(@PathVariable long id, @RequestBody DecisionRequest req) {
        String comment = requireComment(req);
        ReimbursementApproval approval = requireAssigned(id, currentEmployee());
        approval.pendingApproval_approve(comment);
        return toDto(approval);
    }

    @PostMapping("/{id}/reject")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.APPROVE_FILING)
    @Transactional
    public PendingApprovalDto reject(@PathVariable long id, @RequestBody DecisionRequest req) {
        String comment = requireComment(req);
        ReimbursementApproval approval = requireAssigned(id, currentEmployee());
        approval.pendingApproval_reject(comment);
        return toDto(approval);
    }

    private Employee currentEmployee() {
        User user = systemUserService.getCurrentUser();
        if (!(user instanceof EmployeeUser employeeUser) || employeeUser.getEmployee() == null) {
            throw ApiRejection.forbidden("EMPLOYEE_IDENTITY_REQUIRED",
                    "当前账号未绑定员工流程身份，不能审批报销单");
        }
        return employeeUser.getEmployee();
    }

    private Map<DutyCode, Employee> assignees() {
        Map<DutyCode, Employee> assignees = new HashMap<>();
        for (DutyAssignment assignment : dutyService.assignments()) {
            assignees.put(assignment.getCode(), assignment.getAssignee());
        }
        return assignees;
    }

    // 非本人职责或已出结论的审批按不存在处理，不暴露他人待办与历史结论
    private ReimbursementApproval requireAssigned(long id, Employee employee) {
        ReimbursementApproval approval = objectFactory.get(ReimbursementApproval.class, id);
        if (approval == null || !"PENDING".equals(approval.getOutcome())) {
            throw ApiRejection.notFound("APPROVAL_NOT_FOUND", "审批任务不存在");
        }
        Employee assignee = assignees().get(approval.getDutyCode());
        if (assignee == null || !Objects.equals(assignee.getId(), employee.getId())) {
            throw ApiRejection.notFound("APPROVAL_NOT_FOUND", "审批任务不存在");
        }
        return approval;
    }

    private String requireComment(DecisionRequest req) {
        String comment = req == null || req.comment() == null ? "" : req.comment().trim();
        if (comment.isEmpty()) {
            throw ApiRejection.badRequest("COMMENT_REQUIRED", "请填写审批意见");
        }
        return comment;
    }

    private PendingApprovalDto toDto(ReimbursementApproval approval) {
        ReimbursementOrder filing = approval.getFiling();
        return new PendingApprovalDto(
                approval.getId(),
                filing == null ? null : filing.getId(),
                approval.getApplicantId(),
                filing == null || filing.getApplicant() == null ? null : filing.getApplicant().getName(),
                approval.getPurpose(),
                approval.getCostCenter(),
                filing == null ? null : filing.getCostCenterName(),
                approval.getAmount(),
                approval.getCurrency(),
                approval.getRoundNo(),
                approval.getDutyCode() == null ? null : approval.getDutyCode().name(),
                dutyLabelOf(approval.getDutyCode()),
                approval.getSubmittedAt(),
                approval.getOutcome());
    }

    private String dutyLabelOf(DutyCode code) {
        if (code == null) {
            return null;
        }
        return switch (code) {
            case financeApproval -> "财务审批";
            case cashier -> "出纳";
        };
    }
}
