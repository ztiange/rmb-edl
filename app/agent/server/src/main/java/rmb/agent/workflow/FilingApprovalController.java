package rmb.agent.workflow;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.mylang.pf.IObjectFactory;
import jakarta.servlet.http.HttpServletRequest;
import rmb.agent.channel.Actions;
import rmb.agent.channel.ConfirmInChat;
import rmb.agent.channel.Facts;
import rmb.agent.channel.Subjects;
import rmb.agent.channel.WriteGuard;
import rmb.agent.reimbursement.FilingFacts;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.common.ApiRejection;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.app.core.workflow.TaskCenter;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationDAO;
import rmb.domain.reimbursement.ReimbursementApproval;
import rmb.domain.reimbursement.ReimbursementOrder;

/**
 * 报销审批人侧接口（UC-02-02 步骤 5–6、UC-02-03 步骤 6、REV-EXP-47）。
 *
 * 待办归属读任务表里流程启动时的责任人快照（UC-11-05 V1）：改派职责不移动在办任务。
 * 审批金额与事由取流程实例快照；整单批准即公司认账，驳回回同一报销单草稿，不支持调整核准金额。
 * 备用金报销与直报共用同一流程类型，这里不再按填报类别分路径。
 */
@RestController
@RequestMapping("/api/agent/filing-approvals")
public class FilingApprovalController {

    public record DecisionRequest(String comment) {
    }

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private Actions actions;

    @Autowired
    private WriteGuard guard;

    @Autowired
    private Subjects subjects;

    @Autowired
    private TaskCenter taskCenter;

    @Autowired
    private FilingFacts filingFacts;

    @Autowired
    private ExpenseApplicationDAO applicationDAO;

    // 本人名下在办的报销审批；没有待办时返回空列表而不是报错
    @GetMapping
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.APPROVE_FILING)
    @Transactional(readOnly = true)
    public Facts.ApprovalList list() {
        subjects.requireEmployee();
        List<Facts.Approval> items = new ArrayList<>();
        for (ReimbursementApproval approval : pendingOwned()) {
            items.add(factOf(approval));
        }
        return new Facts.ApprovalList(java.time.Instant.now().toString(), items);
    }

    @GetMapping("/{id}")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.APPROVE_FILING)
    @Transactional(readOnly = true)
    public FilingApprovalDetail detail(@PathVariable long id) {
        ReimbursementApproval approval = requireOwned(id);
        return new FilingApprovalDetail(java.time.Instant.now().toString(),
                approval.getFiling() == null ? null : approval.getFiling().getId(), factOf(approval));
    }

    // 审批视角的整单详情：审批人在待办里查看事由、明细与票据后再决定，只读
    @GetMapping("/{id}/filing")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.APPROVE_FILING)
    @Transactional(readOnly = true)
    public Facts.FilingDetail filing(@PathVariable long id) {
        ReimbursementOrder filing = requireOwned(id).getFiling();
        if (filing == null) {
            throw ApiRejection.notFound("FILING_NOT_FOUND", "报销单不存在");
        }
        return new Facts.FilingDetail(java.time.Instant.now().toString(), filingFacts.of(filing, true));
    }

    // 批准：只接受原样全额批准，不接收核准金额；通过即公司认账并形成补付安排（差额为 0 时不形成）
    @PostMapping("/{id}/approve")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.APPROVE_FILING)
    @Transactional
    public FilingApprovalDetail approve(@PathVariable long id, @RequestBody(required = false) DecisionRequest req,
            HttpServletRequest request) {
        String comment = requireComment(req);
        ReimbursementApproval approval = requireOwned(id);
        Facts.Approval snapshot = factOf(approval);
        guard.requireConfirmation(request, "approveFiling", "filingApproval", id, "批准报销单", List.of(
                new ConfirmInChat.Item("审批单", "#" + id),
                new ConfirmInChat.Item("报销单", "#" + filingIdOf(approval)),
                new ConfirmInChat.Item("申请人", textOf(snapshot.applicantName()) + "（" + textOf(snapshot.applicantId()) + "）"),
                new ConfirmInChat.Item("事由", textOf(snapshot.purpose())),
                new ConfirmInChat.Item("报销金额", snapshot.amount() + " " + snapshot.currency()),
                new ConfirmInChat.Item("审批意见", comment),
                new ConfirmInChat.Item("结论", "原样全额批准；公司认账并形成补付安排")));
        approval.pendingApproval_approve(comment);
        return new FilingApprovalDetail(java.time.Instant.now().toString(),
                filingIdOf(approval), factOf(approval));
    }

    // 驳回：报销单退回草稿并保留驳回结论，申请人修订后重提产生新一轮审批
    @PostMapping("/{id}/reject")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.APPROVE_FILING)
    @Transactional
    public FilingApprovalDetail reject(@PathVariable long id, @RequestBody(required = false) DecisionRequest req,
            HttpServletRequest request) {
        String comment = requireComment(req);
        ReimbursementApproval approval = requireOwned(id);
        Facts.Approval snapshot = factOf(approval);
        guard.requireConfirmation(request, "rejectFiling", "filingApproval", id, "驳回报销单", List.of(
                new ConfirmInChat.Item("审批单", "#" + id),
                new ConfirmInChat.Item("报销单", "#" + filingIdOf(approval)),
                new ConfirmInChat.Item("申请人", textOf(snapshot.applicantName()) + "（" + textOf(snapshot.applicantId()) + "）"),
                new ConfirmInChat.Item("事由", textOf(snapshot.purpose())),
                new ConfirmInChat.Item("报销金额", snapshot.amount() + " " + snapshot.currency()),
                new ConfirmInChat.Item("审批意见", comment),
                new ConfirmInChat.Item("结论", "驳回；报销单退回草稿，修订后重提")));
        approval.pendingApproval_reject(comment);
        return new FilingApprovalDetail(java.time.Instant.now().toString(),
                filingIdOf(approval), factOf(approval));
    }

    // 本人名下仍在办、且尚未出结论的报销审批（与实体任务同一套取数）
    List<ReimbursementApproval> pendingOwned() {
        List<ReimbursementApproval> items = new ArrayList<>();
        for (TaskCenter.EntityTask<ReimbursementApproval> task : taskCenter.myReimbursementApprovals()) {
            items.add(task.target());
        }
        return items;
    }

    // 审批单连同它审的那张报销单 id：助手据此读取整单明细与票据
    public record FilingApprovalDetail(String asOf, Long filingId, Facts.Approval approval) {
    }

    // 非本人名下在办任务或已出结论的审批按不存在处理：不暴露他人待办与已办结论
    private ReimbursementApproval requireOwned(long id) {
        subjects.requireEmployee();
        ReimbursementApproval approval = objectFactory.get(ReimbursementApproval.class, id);
        if (approval == null || !"PENDING".equals(approval.getOutcome()) || !taskCenter.owns(approval)) {
            throw ApiRejection.notFound("APPROVAL_NOT_FOUND", "审批任务不存在");
        }
        return approval;
    }

    private Long filingIdOf(ReimbursementApproval approval) {
        return approval.getFiling() == null ? null : approval.getFiling().getId();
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

    Facts.Approval factOf(ReimbursementApproval approval) {
        ReimbursementOrder filing = approval.getFiling();
        BigDecimal amount = approval.getAmount();
        String currency = approval.getCurrency();
        String costCenterName = costCenterNameOf(filing);
        String submittedAt = approval.getSubmittedAt() == null ? null : approval.getSubmittedAt().toInstant().toString();
        return new Facts.Approval(
                approval.getId(),
                approval.getApplicantId(),
                filing == null || filing.getApplicant() == null ? null : filing.getApplicant().getName(),
                approval.getPurpose(),
                approval.getCostCenter(),
                costCenterName,
                amount == null ? null : amount.toPlainString(),
                currency,
                approval.getRoundNo(),
                approval.getDutyCode() == null ? null : approval.getDutyCode().name(),
                submittedAt,
                approval.getOutcome(),
                "REJECTED".equals(approval.getOutcome()) && filing != null ? filing.getRejectReason() : null,
                decidedAtOf(approval, filing),
                actions.forFilingApproval(approval));
    }

    // 流程实例不冗余结论时间，按结论取报销单上的事实：批准 → 认账时间；驳回 → 驳回时间
    private String decidedAtOf(ReimbursementApproval approval, ReimbursementOrder filing) {
        if (filing == null) {
            return null;
        }
        Date decidedAt = "REJECTED".equals(approval.getOutcome()) ? filing.getRejectedAt()
                : "APPROVED".equals(approval.getOutcome()) ? filing.getApprovedAt() : null;
        return decidedAt == null ? null : decidedAt.toInstant().toString();
    }

    // 备用金报销单不在单上冗余归属名，审批视图回查申请生效方案（同页面通道 ReimbursementApprovalController.toDto）
    private String costCenterNameOf(ReimbursementOrder filing) {
        if (filing == null) {
            return null;
        }
        if (filing.getCostCenterName() != null || filing.getSourceApplication() == null) {
            return filing.getCostCenterName();
        }
        ExpenseApplication application = applicationDAO.findById(filing.getSourceApplication().getId());
        ApplicationProposal proposal = application == null ? null : application.getEffectiveProposal();
        return proposal == null ? null : proposal.getCostCenterName();
    }
}
