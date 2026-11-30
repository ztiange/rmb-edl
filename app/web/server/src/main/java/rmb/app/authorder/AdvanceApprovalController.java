package rmb.app.authorder;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.langlab.domain.security.User;
import edu.fudan.langlab.domain.task.TSKTask;
import edu.fudan.langlab.domain.workflow.BusinessProcess;
import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.common.ApiRejection;
import rmb.app.core.workflow.ApprovalTaskQuery;
import rmb.app.core.workflow.TaskAction;
import rmb.domain.authorder.AdvanceApplicationForm;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeUser;

// 备用金审批工作台（步骤 5，UC-01-01 步骤 5–6）：任务驱动——待办归属读流程启动时快照的 TSKTask，
// 改派职责不移动在办任务（UC-11-05 V1、WF-R6）。只接受原样全额批准或驳回；办理仍由 approveAdvance
// 权限门禁（REV-ORG-08：指定不赋权）。驳回释放本轮预算占用由领域流程完成（V3）。
@RestController
@RequestMapping("/api/authorder/advance-approvals")
public class AdvanceApprovalController {

    public record DecisionRequest(String comment) {
    }

    public record PendingApprovalDto(Long id, String applicantId, String applicantName,
            String purpose, String costCenter, String costCenterName,
            BigDecimal amount, String currency, Integer roundNo, String dutyCode, String dutyLabel,
                    Date submittedAt, String outcome, Long taskId, List<TaskAction> actions) {
    }

    @Autowired
    private ApprovalTaskQuery taskQuery;

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private IObjectFactory objectFactory;

    // 待审批列表：只呈现本人名下在办的备用金审批任务（归属快照），不暴露他人待办
    @GetMapping
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPROVE_ADVANCE)
    @Transactional(readOnly = true)
    public Map<String, Object> list() {
        List<PendingApprovalDto> items = new ArrayList<>();
        for (TSKTask task : taskQuery.myProcessingTasks()) {
            BusinessProcess process = ApprovalTaskQuery.processOf(task);
            if (process instanceof ExpenseApplicationApproval approval
                    && "PENDING".equals(approval.getOutcome())) {
                items.add(toDto(approval, task));
            }
        }
        return Map.of("items", items, "total", items.size());
    }

    @GetMapping("/{id}")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPROVE_ADVANCE)
    @Transactional(readOnly = true)
    public PendingApprovalDto detail(@PathVariable long id) {
        return toDto(requireOwned(id), null);
    }

    // 批准：只接受全额批准，不接收核准金额（UC-01-01 §7）；通过后申请生效并形成放款安排
    @PostMapping("/{id}/approve")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPROVE_ADVANCE)
    @Transactional
    public PendingApprovalDto approve(@PathVariable long id, @RequestBody DecisionRequest req) {
        String comment = requireComment(req);
        ExpenseApplicationApproval approval = requireOwned(id);
        approval.pendingApproval_approve(comment);
        return toDto(approval, null);
    }

    // 驳回：本轮预算占用全额释放，申请退回可修改状态；原方案与原流程保留（V3）
    @PostMapping("/{id}/reject")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPROVE_ADVANCE)
    @Transactional
    public PendingApprovalDto reject(@PathVariable long id, @RequestBody DecisionRequest req) {
        String comment = requireComment(req);
        ExpenseApplicationApproval approval = requireOwned(id);
        approval.pendingApproval_reject(comment);
        return toDto(approval, null);
    }

    private Employee currentEmployee() {
        User user = systemUserService.getCurrentUser();
        if (!(user instanceof EmployeeUser employeeUser) || employeeUser.getEmployee() == null) {
            throw ApiRejection.forbidden("EMPLOYEE_IDENTITY_REQUIRED",
                    "当前账号未绑定员工流程身份，不能审批备用金申请");
        }
        return employeeUser.getEmployee();
    }

    // 非本人名下在办任务或已出结论的审批按不存在处理：不暴露他人待办与已办结论
    private ExpenseApplicationApproval requireOwned(long id) {
        currentEmployee();
        ExpenseApplicationApproval approval = objectFactory.get(ExpenseApplicationApproval.class, id);
        if (approval == null || !"PENDING".equals(approval.getOutcome()) || !taskQuery.owns(approval)) {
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

    private PendingApprovalDto toDto(ExpenseApplicationApproval approval, TSKTask task) {
        AdvanceApplicationForm form = approval.getForm();
        ApplicationProposal proposal = form == null ? null : form.getApplication().getCurrentProposal();
        ExpenseApplication application = form == null ? null : form.getApplication();
        // 待办卡片取流程实例的提交时快照（workflow-integration §1）：驳回修订后 currentProposal 已换成
        // 新草稿，回查单据会显示下一轮内容；快照缺失的早期实例才回退到方案与形式。
        String purpose = approval.getPurpose() != null ? approval.getPurpose()
                : proposal == null ? null : proposal.getPurpose();
        String currency = approval.getCurrency() != null ? approval.getCurrency()
                : form == null || form.getAmount() == null ? null : form.getAmount().getCurrency();
        Integer roundNo = approval.getRoundNo() != null ? approval.getRoundNo()
                : proposal == null ? null : proposal.getSequenceNo();
        Date submittedAt = approval.getSubmittedAt() != null ? approval.getSubmittedAt() : approval.getStartDate();
        return new PendingApprovalDto(
                approval.getId(),
                approval.getApplicantId(),
                applicantNameOf(application),
                purpose,
                        approval.getCostCenter(),
                proposal == null ? null : proposal.getCostCenterName(),
                approval.getAmount(),
                currency,
                        roundNo,
                approval.getDutyCode() == null ? null : approval.getDutyCode().name(),
                dutyLabelOf(approval.getDutyCode()),
                submittedAt,
                        approval.getOutcome(),
                task == null ? null : task.getId(),
                TaskAction.APPROVAL);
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