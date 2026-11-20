package rmb.app.authorder;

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
import rmb.domain.authorder.AdvanceApplicationForm;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.domain.authorder.ExpenseApplicationApprovalService;
import rmb.domain.organization.DutyAssignment;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.DutyConfigurationService;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeUser;

// 备用金审批工作台（步骤 5，UC-01-01 步骤 5–6）：按「财务审批」职责解析当前员工负责的待办，
// 只接受原样全额批准或驳回。职责指定回答「谁来做」，办理仍由 approveAdvance 权限门禁
// （REV-ORG-08：指定不赋权）。驳回释放本轮预算占用由领域流程完成（V3）。
@RestController
@RequestMapping("/api/authorder/advance-approvals")
public class AdvanceApprovalController {

    public record DecisionRequest(String comment) {
    }

    public record PendingApprovalDto(Long id, String applicantId, String applicantName,
            String purpose, String costCenter, String costCenterName,
            BigDecimal amount, String currency, String dutyCode, String dutyLabel,
            Date submittedAt, String outcome) {
    }

    @Autowired
    private ExpenseApplicationApprovalService approvalService;

    @Autowired
    private DutyConfigurationService dutyService;

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private IObjectFactory objectFactory;

    // 待审批列表：只呈现本人按职责负责的流程实例，不暴露其他人的待办
    @GetMapping
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPROVE_ADVANCE)
    @Transactional(readOnly = true)
    public Map<String, Object> list() {
        Employee employee = currentEmployee();
        Map<DutyCode, Employee> assignees = assignees();
        List<PendingApprovalDto> items = new ArrayList<>();
        for (ExpenseApplicationApproval approval : approvalService.pendingApprovals()) {
            Employee assignee = assignees.get(approval.getDutyCode());
            if (assignee != null && Objects.equals(assignee.getId(), employee.getId())) {
                items.add(toDto(approval));
            }
        }
        return Map.of("items", items, "total", items.size());
    }

    @GetMapping("/{id}")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPROVE_ADVANCE)
    @Transactional(readOnly = true)
    public PendingApprovalDto detail(@PathVariable long id) {
        return toDto(requireAssigned(id, currentEmployee()));
    }

    // 批准：只接受全额批准，不接收核准金额（UC-01-01 §7）；通过后申请生效并形成放款安排
    @PostMapping("/{id}/approve")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPROVE_ADVANCE)
    @Transactional
    public PendingApprovalDto approve(@PathVariable long id, @RequestBody DecisionRequest req) {
        String comment = requireComment(req);
        ExpenseApplicationApproval approval = requireAssigned(id, currentEmployee());
        approval.pendingApproval_approve(comment);
        return toDto(approval);
    }

    // 驳回：本轮预算占用全额释放，申请退回可修改状态；原方案与原流程保留（V3）
    @PostMapping("/{id}/reject")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPROVE_ADVANCE)
    @Transactional
    public PendingApprovalDto reject(@PathVariable long id, @RequestBody DecisionRequest req) {
        String comment = requireComment(req);
        ExpenseApplicationApproval approval = requireAssigned(id, currentEmployee());
        approval.pendingApproval_reject(comment);
        return toDto(approval);
    }

    private Employee currentEmployee() {
        User user = systemUserService.getCurrentUser();
        if (!(user instanceof EmployeeUser employeeUser) || employeeUser.getEmployee() == null) {
            throw ApiRejection.forbidden("EMPLOYEE_IDENTITY_REQUIRED",
                    "当前账号未绑定员工流程身份，不能审批备用金申请");
        }
        return employeeUser.getEmployee();
    }

    // 当前指定表：职责码 → 员工；未指定的职责不出现在结果里，不兜底
    private Map<DutyCode, Employee> assignees() {
        Map<DutyCode, Employee> assignees = new HashMap<>();
        for (DutyAssignment assignment : dutyService.assignments()) {
            assignees.put(assignment.getCode(), assignment.getAssignee());
        }
        return assignees;
    }

    // 非本人职责或已出结论的审批按不存在处理：不暴露他人待办与已办结论
    private ExpenseApplicationApproval requireAssigned(long id, Employee employee) {
        ExpenseApplicationApproval approval = objectFactory.get(ExpenseApplicationApproval.class, id);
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

    private PendingApprovalDto toDto(ExpenseApplicationApproval approval) {
        AdvanceApplicationForm form = approval.getForm();
        ApplicationProposal proposal = form == null ? null : form.getApplication().getCurrentProposal();
        ExpenseApplication application = form == null ? null : form.getApplication();
        return new PendingApprovalDto(
                approval.getId(),
                approval.getApplicantId(),
                applicantNameOf(application),
                proposal == null ? null : proposal.getPurpose(),
                approval.getCostCenter(),
                proposal == null ? null : proposal.getCostCenterName(),
                approval.getAmount(),
                form == null || form.getAmount() == null ? null : form.getAmount().getCurrency(),
                approval.getDutyCode() == null ? null : approval.getDutyCode().name(),
                dutyLabelOf(approval.getDutyCode()),
                approval.getStartDate(),
                approval.getOutcome());
    }

    // 申请人姓名取 ref 快照，不 join 员工档案（跨上下文引用只保存身份与快照）
    private String applicantNameOf(ExpenseApplication application) {
        return application == null || application.getApplicant() == null ? null
                : application.getApplicant().getName();
    }

    // 职责码随版本由代码声明，界面文案在此集中映射，不入库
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
