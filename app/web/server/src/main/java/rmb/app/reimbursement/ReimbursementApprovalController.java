package rmb.app.reimbursement;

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
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationDAO;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeUser;
import rmb.domain.reimbursement.ReimbursementApproval;
import rmb.domain.reimbursement.ReimbursementOrder;

// 报销审批工作台（步骤 11，UC-02-02 步骤 5–6、REV-EXP-47）：任务驱动——待办归属读流程启动时快照的
// TSKTask，改派职责不移动在办任务（UC-11-05 V1、WF-R6）。整单批准即公司认账（领域批准事件编排认账、
// 预算与补付），驳回回同一报销单草稿；不支持调整核准金额。办理仍由 approveFiling 权限门禁（REV-ORG-08）。
@RestController
@RequestMapping("/api/reimbursement/approvals")
public class ReimbursementApprovalController {

    public record DecisionRequest(String comment) {
    }

    public record PendingApprovalDto(Long id, Long filingId, String applicantId, String applicantName,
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

    @Autowired
    private ExpenseApplicationDAO applicationDAO;

    @Autowired
    private FilingView filingView;

    @GetMapping
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.APPROVE_FILING)
    @Transactional(readOnly = true)
    public Map<String, Object> list() {
        List<PendingApprovalDto> items = new ArrayList<>();
        for (TSKTask task : taskQuery.myProcessingTasks()) {
            BusinessProcess process = ApprovalTaskQuery.processOf(task);
            if (process instanceof ReimbursementApproval approval
                    && "PENDING".equals(approval.getOutcome())) {
                items.add(toDto(approval, task));
            }
        }
        return Map.of("items", items, "total", items.size());
    }

    @GetMapping("/{id}")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.APPROVE_FILING)
    @Transactional(readOnly = true)
    public PendingApprovalDto detail(@PathVariable long id) {
        return toDto(requireOwned(id), null);
    }

    // 审批视角的整单详情：审批人在待办里查看事由、明细与票据后再决定，只读；
    // 可见范围与批准/驳回同一 requireOwned 判定，非本人名下在办任务按不存在处理。
    @GetMapping("/{id}/filing")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.APPROVE_FILING)
    @Transactional(readOnly = true)
    public FilingView.FilingDto filing(@PathVariable long id) {
        ReimbursementOrder filing = requireOwned(id).getFiling();
        if (filing == null) {
            throw ApiRejection.notFound("FILING_NOT_FOUND", "报销单不存在");
        }
        return filingView.toDto(filing, true);
    }

    @PostMapping("/{id}/approve")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.APPROVE_FILING)
    @Transactional
    public PendingApprovalDto approve(@PathVariable long id, @RequestBody DecisionRequest req) {
        String comment = requireComment(req);
        ReimbursementApproval approval = requireOwned(id);
        approval.pendingApproval_approve(comment);
        return toDto(approval, null);
    }

    @PostMapping("/{id}/reject")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.APPROVE_FILING)
    @Transactional
    public PendingApprovalDto reject(@PathVariable long id, @RequestBody DecisionRequest req) {
        String comment = requireComment(req);
        ReimbursementApproval approval = requireOwned(id);
        approval.pendingApproval_reject(comment);
        return toDto(approval, null);
    }

    private Employee currentEmployee() {
        User user = systemUserService.getCurrentUser();
        if (!(user instanceof EmployeeUser employeeUser) || employeeUser.getEmployee() == null) {
            throw ApiRejection.forbidden("EMPLOYEE_IDENTITY_REQUIRED",
                    "当前账号未绑定员工流程身份，不能审批报销单");
        }
        return employeeUser.getEmployee();
    }

    // 非本人名下在办任务或已出结论的审批按不存在处理，不暴露他人待办与历史结论
    private ReimbursementApproval requireOwned(long id) {
        currentEmployee();
        ReimbursementApproval approval = objectFactory.get(ReimbursementApproval.class, id);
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

    private PendingApprovalDto toDto(ReimbursementApproval approval, TSKTask task) {
        ReimbursementOrder filing = approval.getFiling();
        String purpose = approval.getPurpose();
        String costCenterName = filing == null ? null : filing.getCostCenterName();
        // 备用金报销单不在单上冗余事由与归属名，审批视图回查申请生效方案（同 AdvanceFilingController.toDto）
        if (filing != null && filing.getSourceApplication() != null
                && (purpose == null || costCenterName == null)) {
            ExpenseApplication application = applicationDAO.findById(filing.getSourceApplication().getId());
            ApplicationProposal proposal = application == null ? null : application.getEffectiveProposal();
            if (proposal != null) {
                purpose = purpose == null ? proposal.getPurpose() : purpose;
                costCenterName = costCenterName == null ? proposal.getCostCenterName() : costCenterName;
            }
        }
        return new PendingApprovalDto(
                approval.getId(),
                filing == null ? null : filing.getId(),
                approval.getApplicantId(),
                filing == null || filing.getApplicant() == null ? null : filing.getApplicant().getName(),
                purpose,
                approval.getCostCenter(),
                costCenterName,
                approval.getAmount(),
                approval.getCurrency(),
                approval.getRoundNo(),
                approval.getDutyCode() == null ? null : approval.getDutyCode().name(),
                dutyLabelOf(approval.getDutyCode()),
                approval.getSubmittedAt(),
                approval.getOutcome(),
                task == null ? null : task.getId(),
                TaskAction.APPROVAL);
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