package rmb.app.web.task;

import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.langlab.domain.task.TSKTask;
import edu.fudan.langlab.domain.workflow.BusinessProcess;
import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.Permissions;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.authorder.AdvanceApplicationView;
import rmb.app.authorder.AdvanceApprovalView;
import rmb.app.authorder.AdvanceSettlementView;
import rmb.app.common.ApiRejection;
import rmb.app.core.workflow.TaskCenter;
import rmb.app.fundexecution.FundArrangementView;
import rmb.app.reimbursement.FilingView;
import rmb.app.reimbursement.ReimbursementApprovalView;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.ReimbursementApproval;
import rmb.domain.reimbursement.ReimbursementOrder;

/**
 * 统一待办：清单只回答「现在有哪些任务要办」，详情回答「这件事是什么、能办什么」。
 *
 * 清单直接从任务表取本人名下在办任务，一条任务一行：不按业务类型分流、不加载业务对象、
 * 不按业务状态二次筛选；匹配组之类的非任务对象不会出现在这里。
 * 权限只闸住详情与办理，不闸住清单——没有办理权限的任务仍会列出，详情里说明卡在哪一步。
 */
@RestController
@RequestMapping("/api/tasks")
public class TaskController {

    public record TaskItemDto(Long taskId, String taskType, String taskName, String description,
            String status, Date since, String sourceKind, String targetType, Long targetId,
            String declaration) {
    }

    public record TaskDetailDto(TaskItemDto task, String objectType, Long objectId, Object detail,
            String blockedReason) {
    }

    @Autowired
    private TaskCenter taskCenter;

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private AdvanceApplicationView applicationView;

    @Autowired
    private AdvanceApprovalView advanceApprovalView;

    @Autowired
    private ReimbursementApprovalView reimbursementApprovalView;

    @Autowired
    private AdvanceSettlementView settlementView;

    @Autowired
    private FundArrangementView arrangementView;

    @Autowired
    private FilingView filingView;

    @GetMapping
    @Transactional(readOnly = true)
    public Map<String, Object> list() {
        systemUserService.requireEmployee();
        List<TaskItemDto> items = new ArrayList<>();
        for (TaskCenter.TaskItem item : taskCenter.myTaskItems()) {
            items.add(toDto(item));
        }
        return Map.of("items", items, "total", items.size());
    }

    // 详情按任务类型分派到各业务视图：办理仍走原有业务端点，这里只负责归属、权限与目标解析
    @GetMapping("/{taskId}")
    @Transactional(readOnly = true)
    public TaskDetailDto detail(@PathVariable long taskId) {
        Employee employee = systemUserService.requireEmployee();
        TSKTask task = taskCenter.myTask(taskId);
        if (task == null) {
            throw ApiRejection.notFound("TASK_NOT_FOUND", "任务不存在、已结束或不在本人名下");
        }
        TaskItemDto item = toDto(taskCenter.itemOf(task));
        String accountId = systemUserService.currentAccountId();
        return switch (item.taskType()) {
            case "advanceApproval" -> advanceApproval(task, item, accountId);
            case "reimbursementApproval" -> reimbursementApproval(task, item, accountId);
            case "advanceDraft", "advanceRevision" -> advanceApplication(task, item, accountId);
            case "advanceBalance" -> advanceBalance(task, item, accountId, employee);
            case "advanceRefund" -> advanceRefund(task, item, accountId, employee);
            case "filingDraft", "filingRevision" -> filing(task, item, accountId);
            case "arrangementPending", "arrangementMatching" -> arrangement(task, item, accountId);
            default -> blocked(item, "该任务类型暂未提供详情与办理入口");
        };
    }

    private TaskDetailDto advanceApproval(TSKTask task, TaskItemDto item, String accountId) {
        if (!allowed(accountId, Permissions.AUTHORDER, Permissions.APPROVE_ADVANCE)) {
            return blocked(item, "无办理权限（authorder.approveAdvance）");
        }
        BusinessProcess process = TaskCenter.processOf(task);
        if (!(process instanceof ExpenseApplicationApproval approval)) {
            return blocked(item, "任务绑定的审批流程不存在");
        }
        return new TaskDetailDto(item, "advanceApproval", approval.getId(),
                advanceApprovalView.toDto(approval), null);
    }

    private TaskDetailDto reimbursementApproval(TSKTask task, TaskItemDto item, String accountId) {
        if (!allowed(accountId, Permissions.REIMBURSEMENT, Permissions.APPROVE_FILING)) {
            return blocked(item, "无办理权限（reimbursement.approveFiling）");
        }
        BusinessProcess process = TaskCenter.processOf(task);
        if (!(process instanceof ReimbursementApproval approval)) {
            return blocked(item, "任务绑定的审批流程不存在");
        }
        return new TaskDetailDto(item, "reimbursementApproval", approval.getId(),
                reimbursementApprovalView.toDto(approval), null);
    }

    private TaskDetailDto advanceApplication(TSKTask task, TaskItemDto item, String accountId) {
        if (!allowed(accountId, Permissions.AUTHORDER, Permissions.APPLY_ADVANCE)) {
            return blocked(item, "无办理权限（authorder.applyAdvance）");
        }
        AdvanceApplication application = taskCenter.targetOf(task, AdvanceApplication.class);
        if (application == null) {
            return blocked(item, "任务声明的备用金申请不存在");
        }
        return new TaskDetailDto(item, "advanceApplication", application.getId(),
                applicationView.toDto(application), null);
    }

    // 余额二选一：继续报销与发起结清分别授权，任一权限即可查看
    private TaskDetailDto advanceBalance(TSKTask task, TaskItemDto item, String accountId, Employee employee) {
        boolean canFile = allowed(accountId, Permissions.REIMBURSEMENT, Permissions.FILE_ADVANCE);
        boolean canSettle = allowed(accountId, Permissions.AUTHORDER, Permissions.SETTLE_ADVANCE);
        if (!canFile && !canSettle) {
            return blocked(item, "无办理权限（reimbursement.fileAdvance / authorder.settleAdvance）");
        }
        AdvanceApplication application = taskCenter.targetOf(task, AdvanceApplication.class);
        if (application == null) {
            return blocked(item, "任务声明的备用金申请不存在");
        }
        return new TaskDetailDto(item, "advanceBalance", application.getId(),
                settlementView.toDto(application, employee), null);
    }

    // 退款待办挂退款安排，结清入口按其来源回到原备用金申请
    private TaskDetailDto advanceRefund(TSKTask task, TaskItemDto item, String accountId, Employee employee) {
        if (!allowed(accountId, Permissions.AUTHORDER, Permissions.SETTLE_ADVANCE)) {
            return blocked(item, "无办理权限（authorder.settleAdvance）");
        }
        FundArrangement refund = taskCenter.targetOf(task, FundArrangement.class);
        if (refund == null || refund.getSource() == null
                || !AdvanceApplication.class.getName().equals(refund.getSource().getSource())) {
            return blocked(item, "任务声明的退款安排不存在");
        }
        AdvanceApplication application = objectFactory.get(AdvanceApplication.class, refund.getSource().getId());
        if (application == null) {
            return blocked(item, "退款安排来源的备用金申请不存在");
        }
        return new TaskDetailDto(item, "advanceSettlement", application.getId(),
                settlementView.toDto(application, employee), null);
    }

    // 直报与备用金填报按单上的直报标志分开授权
    private TaskDetailDto filing(TSKTask task, TaskItemDto item, String accountId) {
        ReimbursementOrder order = taskCenter.targetOf(task, ReimbursementOrder.class);
        if (order == null) {
            return blocked(item, "任务声明的报销单不存在");
        }
        boolean direct = Boolean.TRUE.equals(order.getDirectFiling());
        String action = direct ? Permissions.FILE_DIRECT : Permissions.FILE_ADVANCE;
        if (!allowed(accountId, Permissions.REIMBURSEMENT, action)) {
            return blocked(item, "无办理权限（reimbursement." + action + "）");
        }
        return new TaskDetailDto(item, direct ? "directFiling" : "advanceFiling", order.getId(),
                filingView.toDto(order, true), null);
    }

    private TaskDetailDto arrangement(TSKTask task, TaskItemDto item, String accountId) {
        if (!allowed(accountId, Permissions.FUNDEXECUTION, Permissions.HANDLE_ARRANGEMENT)) {
            return blocked(item, "无办理权限（fundexecution.handleArrangement）");
        }
        FundArrangement arrangement = taskCenter.targetOf(task, FundArrangement.class);
        if (arrangement == null) {
            return blocked(item, "任务声明的资金安排不存在");
        }
        return new TaskDetailDto(item, "fundArrangement", arrangement.getId(),
                arrangementView.toDto(arrangement), null);
    }

    private TaskDetailDto blocked(TaskItemDto item, String reason) {
        return new TaskDetailDto(item, null, null, null, reason);
    }

    private TaskItemDto toDto(TaskCenter.TaskItem item) {
        return new TaskItemDto(item.taskId(), item.taskType(), item.taskName(), item.description(),
                item.status(), item.since(), item.sourceKind(), item.targetType(), item.targetId(),
                item.declaration());
    }

    private boolean allowed(String accountId, String resource, String action) {
        return Boolean.TRUE.equals(accountDAO.isAllowed(accountId, resource, action));
    }
}
