package rmb.app.authorder;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.common.ApiRejection;
import rmb.app.core.workflow.ApprovalTaskQuery;
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.domain.organization.Employee;

// 备用金审批工作台（步骤 5，UC-01-01 步骤 5–6）：任务驱动——待办归属读流程启动时快照的 TSKTask，
// 改派职责不移动在办任务（UC-11-05 V1、WF-R6）。只接受原样全额批准或驳回；办理仍由 approveAdvance
// 权限门禁（REV-ORG-08：指定不赋权）。驳回释放本轮预算占用由领域流程完成（V3）。
// 待办清单由统一任务查询给出，这里只保留单条审批的详情与办理。
@RestController
@RequestMapping("/api/authorder/advance-approvals")
public class AdvanceApprovalController {

    public record DecisionRequest(String comment) {
    }

    @Autowired
    private ApprovalTaskQuery taskQuery;

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private AdvanceApprovalView view;

    @GetMapping("/{id}")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPROVE_ADVANCE)
    @Transactional(readOnly = true)
    public AdvanceApprovalView.PendingApprovalDto detail(@PathVariable long id) {
        return view.toDto(requireOwned(id));
    }

    // 批准：只接受全额批准，不接收核准金额（UC-01-01 §7）；通过后申请生效并形成放款安排
    @PostMapping("/{id}/approve")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPROVE_ADVANCE)
    @Transactional
    public AdvanceApprovalView.PendingApprovalDto approve(@PathVariable long id, @RequestBody DecisionRequest req) {
        String comment = requireComment(req);
        ExpenseApplicationApproval approval = requireOwned(id);
        approval.pendingApproval_approve(comment);
        return view.toDto(approval);
    }

    // 驳回：本轮预算占用全额释放，申请退回可修改状态；原方案与原流程保留（V3）
    @PostMapping("/{id}/reject")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPROVE_ADVANCE)
    @Transactional
    public AdvanceApprovalView.PendingApprovalDto reject(@PathVariable long id, @RequestBody DecisionRequest req) {
        String comment = requireComment(req);
        ExpenseApplicationApproval approval = requireOwned(id);
        approval.pendingApproval_reject(comment);
        return view.toDto(approval);
    }

    private Employee currentEmployee() {
        return systemUserService.requireEmployee("当前账号未绑定员工流程身份，不能审批备用金申请");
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
}
