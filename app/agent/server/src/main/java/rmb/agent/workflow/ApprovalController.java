package rmb.agent.workflow;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.langlab.domain.task.TSKTask;
import edu.fudan.mylang.pf.IObjectFactory;
import jakarta.servlet.http.HttpServletRequest;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.common.ApiRejection;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.app.core.workflow.ApprovalTaskQuery;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.agent.channel.Actions;
import rmb.agent.channel.ConfirmInChat;
import rmb.agent.channel.Facts;
import rmb.agent.channel.Subjects;
import rmb.agent.channel.WriteGuard;

/**
 * 审批人侧接口（UC-01-01 步骤 5–6）。
 *
 * 待办归属读任务表里流程启动时的责任人快照（UC-11-05 V1）：改派职责不移动在办任务。
 * 审批金额与事由取流程实例快照，不回查单据当前值——驳回修订后方案已换成下一轮草稿，
 * 回查会让审批人看到别的内容。
 */
@RestController
@RequestMapping("/api/agent/approvals")
public class ApprovalController {

    public record DecisionRequest(String comment) {
    }

    @Autowired
    private ApprovalTaskQuery taskQuery;

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private Actions actions;

    @Autowired
    private WriteGuard guard;

    @Autowired
    private Subjects subjects;

    // 本人名下在办的备用金审批；没有待办时返回空列表而不是报错
    @GetMapping
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPROVE_ADVANCE)
    @Transactional(readOnly = true)
    public Facts.ApprovalList list() {
        subjects.requireEmployee();
        List<Facts.Approval> items = new ArrayList<>();
        for (ExpenseApplicationApproval approval : pendingOwned()) {
            items.add(factOf(approval));
        }
        return new Facts.ApprovalList(java.time.Instant.now().toString(), items);
    }

    @GetMapping("/{id}")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPROVE_ADVANCE)
    @Transactional(readOnly = true)
    public Facts.ApprovalDetail detail(@PathVariable long id) {
        return new Facts.ApprovalDetail(java.time.Instant.now().toString(), factOf(requireOwned(id)));
    }

    // 批准：只接受原样全额批准，不接收核准金额；通过后申请生效并形成放款安排
    @PostMapping("/{id}/approve")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPROVE_ADVANCE)
    @Transactional
    public Facts.ApprovalDetail approve(@PathVariable long id, @RequestBody(required = false) DecisionRequest req,
            HttpServletRequest request) {
        String comment = requireComment(req);
        ExpenseApplicationApproval approval = requireOwned(id);
        Facts.Approval snapshot = factOf(approval);
        guard.requireConfirmation(request, "approve", "approval", id, "批准备用金申请", List.of(
                new ConfirmInChat.Item("审批单", "#" + id),
                new ConfirmInChat.Item("申请人", textOf(snapshot.applicantName()) + "（" + textOf(snapshot.applicantId()) + "）"),
                new ConfirmInChat.Item("事由", textOf(snapshot.purpose())),
                new ConfirmInChat.Item("申请金额", snapshot.amount() + " " + snapshot.currency()),
                new ConfirmInChat.Item("审批意见", comment),
                new ConfirmInChat.Item("结论", "原样全额批准；申请生效并形成放款安排")));
        approval.pendingApproval_approve(comment);
        return new Facts.ApprovalDetail(java.time.Instant.now().toString(), factOf(approval));
    }

    // 驳回：本轮预算占用全额释放，申请退回可修改状态；原方案与原流程保留（V3）
    @PostMapping("/{id}/reject")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPROVE_ADVANCE)
    @Transactional
    public Facts.ApprovalDetail reject(@PathVariable long id, @RequestBody(required = false) DecisionRequest req,
            HttpServletRequest request) {
        String comment = requireComment(req);
        ExpenseApplicationApproval approval = requireOwned(id);
        Facts.Approval snapshot = factOf(approval);
        guard.requireConfirmation(request, "reject", "approval", id, "驳回备用金申请", List.of(
                new ConfirmInChat.Item("审批单", "#" + id),
                new ConfirmInChat.Item("申请人", textOf(snapshot.applicantName()) + "（" + textOf(snapshot.applicantId()) + "）"),
                new ConfirmInChat.Item("事由", textOf(snapshot.purpose())),
                new ConfirmInChat.Item("申请金额", snapshot.amount() + " " + snapshot.currency()),
                new ConfirmInChat.Item("审批意见", comment),
                new ConfirmInChat.Item("结论", "驳回；本轮预算占用全额释放，申请退回可修改")));
        approval.pendingApproval_reject(comment);
        return new Facts.ApprovalDetail(java.time.Instant.now().toString(), factOf(approval));
    }

    // 本人名下仍在办、且尚未出结论的备用金审批
    List<ExpenseApplicationApproval> pendingOwned() {
        List<ExpenseApplicationApproval> items = new ArrayList<>();
        for (TSKTask task : taskQuery.myProcessingTasks()) {
            if (ApprovalTaskQuery.processOf(task) instanceof ExpenseApplicationApproval approval
                    && "PENDING".equals(approval.getOutcome())) {
                items.add(approval);
            }
        }
        return items;
    }

    // 非本人名下在办任务或已出结论的审批按不存在处理：不暴露他人待办与已办结论
    private ExpenseApplicationApproval requireOwned(long id) {
        subjects.requireEmployee();
        ExpenseApplicationApproval approval = objectFactory.get(ExpenseApplicationApproval.class, id);
        if (approval == null || !"PENDING".equals(approval.getOutcome()) || !taskQuery.owns(approval)) {
            throw ApiRejection.notFound("APPROVAL_NOT_FOUND", "审批任务不存在");
        }
        return approval;
    }

    private String textOf(String value) {
        return value == null || value.isBlank() ? "（未填）" : value;
    }

    private String requireComment(DecisionRequest req) {
        String comment = req == null || req.comment() == null ? "" : req.comment().trim();
        if (comment.isEmpty()) {
            throw ApiRejection.badRequest("COMMENT_REQUIRED", "请填写审批意见");
        }
        return comment;
    }

    Facts.Approval factOf(ExpenseApplicationApproval approval) {
        ExpenseApplication application = approval.getForm() == null ? null : approval.getForm().getApplication();
        ApplicationProposal proposal = application == null ? null : application.getCurrentProposal();
        String purpose = approval.getPurpose() != null ? approval.getPurpose()
                : proposal == null ? null : proposal.getPurpose();
        String costCenter = approval.getCostCenter() != null ? approval.getCostCenter()
                : proposal == null ? null : proposal.getCostCenter();
        String costCenterName = proposal == null ? null : proposal.getCostCenterName();
        BigDecimal amount = approval.getAmount() != null ? approval.getAmount()
                : approval.getForm() == null || approval.getForm().getAmount() == null ? null
                        : approval.getForm().getAmount().getAmount();
        String currency = approval.getCurrency() != null ? approval.getCurrency()
                : approval.getForm() == null || approval.getForm().getAmount() == null ? null
                        : approval.getForm().getAmount().getCurrency();
        Integer roundNo = approval.getRoundNo() != null ? approval.getRoundNo()
                : proposal == null ? null : proposal.getSequenceNo();
        String submittedAt = approval.getSubmittedAt() != null ? approval.getSubmittedAt().toInstant().toString()
                : approval.getStartDate() == null ? null : approval.getStartDate().toInstant().toString();
        return new Facts.Approval(
                approval.getId(),
                approval.getApplicantId(),
                application == null || application.getApplicant() == null ? null
                        : application.getApplicant().getName(),
                purpose,
                costCenter,
                costCenterName,
                amount == null ? null : amount.toPlainString(),
                currency,
                roundNo,
                approval.getDutyCode() == null ? null : approval.getDutyCode().name(),
                submittedAt,
                approval.getOutcome(),
                approval.getDecisionComment(),
                approval.getDecidedAt() == null ? null : approval.getDecidedAt().toInstant().toString(),
                actions.forApproval(approval));
    }
}
