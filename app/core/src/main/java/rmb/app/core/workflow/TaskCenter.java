package rmb.app.core.workflow;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import edu.fudan.langlab.domain.task.ProcessTaskExtension;
import edu.fudan.langlab.domain.task.TSKTask;
import edu.fudan.langlab.domain.task.TSKTaskExtension;
import edu.fudan.langlab.domain.workflow.BusinessProcess;
import rmb.domain.authorder.AdvanceApplicationForm;
import rmb.domain.authorder.AdvanceDraftTask;
import rmb.domain.authorder.AdvanceRefundTask;
import rmb.domain.authorder.AdvanceRevisionTask;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ApplicationForm;
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.domain.fundexecution.ArrangementMatchingTask;
import rmb.domain.fundexecution.ArrangementPendingTask;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.reimbursement.FilingDraftTask;
import rmb.domain.reimbursement.FilingRevisionTask;
import rmb.domain.reimbursement.ReimbursementApproval;
import rmb.domain.reimbursement.ReimbursementOrder;

/**
 * 统一任务中心：流程任务（process 的 registTask）与实体任务（task-entity）在同一个视图里取数。
 *
 * 两者本来就是同一张表的两行 {@link TSKTask}——壳、负责人、状态、生成时间都由运行时统一维护，
 * 差异只在扩展类型与业务目标的取得方式。本类把差异收在这里，对调用方只暴露
 * 「任务 + 业务目标 + 稳定任务类型」一种形状：
 * <ul>
 *   <li>流程任务：扩展是 {@code ProcessTaskExtension}，目标经流程实例取得；</li>
 *   <li>实体任务：扩展是 task-entity，目标就是扩展上的目标绑定。</li>
 * </ul>
 * 任务归属一律读流程启动时快照的 {@code TSKTaskOwner}（{@link ApprovalTaskQuery}），
 * 不按当前职责实时过滤（UC-11-05 V1、WF-R6）。
 */
@Component
public class TaskCenter {

    @Autowired
    private ApprovalTaskQuery approvalTaskQuery;

    /** 一条任务及其业务目标；流程任务与实体任务共用这一形状。 */
    public record EntityTask<E>(TSKTask task, E target) {
    }

    // ---- 任务壳：两种任务共用的底层查询 ----

    // 本人名下仍在办的全部任务（流程任务 + 实体任务）
    @Transactional(readOnly = true)
    public List<TSKTask> myProcessingTasks() {
        return approvalTaskQuery.myProcessingTasks();
    }

    public boolean owns(BusinessProcess process) {
        return approvalTaskQuery.owns(process);
    }

    public static BusinessProcess processOf(TSKTask task) {
        return ApprovalTaskQuery.processOf(task);
    }

    // 稳定任务类型：流程任务按流程实例判定，实体任务按扩展类型判定；其余回落到运行时声明
    public String taskTypeOf(TSKTask task) {
        TSKTaskExtension extension = task.getExtension();
        if (extension instanceof ProcessTaskExtension processExtension) {
            BusinessProcess process = processExtension.getBusinessProcess();
            if (process instanceof ExpenseApplicationApproval) {
                return "advanceApproval";
            }
            if (process instanceof ReimbursementApproval) {
                return "reimbursementApproval";
            }
            return "process";
        }
        if (extension instanceof FilingDraftTask) {
            return "filingDraft";
        }
        if (extension instanceof FilingRevisionTask) {
            return "filingRevision";
        }
        if (extension instanceof AdvanceDraftTask) {
            return "advanceDraft";
        }
        if (extension instanceof AdvanceRevisionTask) {
            return "advanceRevision";
        }
        if (extension instanceof AdvanceRefundTask) {
            return "advanceRefund";
        }
        if (extension instanceof ArrangementPendingTask) {
            return "arrangementPending";
        }
        if (extension instanceof ArrangementMatchingTask) {
            return "arrangementMatching";
        }
        return extension == null ? "unknown" : extension.getTaskType();
    }

    // 业务目标标识：流程任务取流程实例，实体任务取目标实体
    public Long targetIdOf(TSKTask task) {
        TSKTaskExtension extension = task.getExtension();
        if (extension instanceof ProcessTaskExtension processExtension) {
            BusinessProcess process = processExtension.getBusinessProcess();
            return process == null ? null : process.getId();
        }
        if (extension instanceof FilingDraftTask filingDraft) {
            return idOf(filingDraft.getReimbursementOrder());
        }
        if (extension instanceof FilingRevisionTask filingRevision) {
            return idOf(filingRevision.getReimbursementOrder());
        }
        if (extension instanceof AdvanceDraftTask advanceDraft) {
            return idOf(advanceDraft.getExpenseApplication());
        }
        if (extension instanceof AdvanceRevisionTask advanceRevision) {
            return idOf(advanceRevision.getExpenseApplication());
        }
        if (extension instanceof AdvanceRefundTask advanceRefund) {
            return idOf(advanceRefund.getExpenseApplication());
        }
        if (extension instanceof ArrangementPendingTask pending) {
            return idOf(pending.getFundArrangement());
        }
        if (extension instanceof ArrangementMatchingTask matching) {
            return idOf(matching.getFundArrangement());
        }
        return null;
    }

    // ---- 实体任务（task-entity） ----

    // 本人名下仍在办、且扩展类型匹配的任务
    @Transactional(readOnly = true)
    public <E> List<E> myTasksOf(Class<E> extensionType) {
        List<E> result = new ArrayList<>();
        for (TSKTask task : myProcessingTasks()) {
            if (extensionType.isInstance(task.getExtension())) {
                result.add(extensionType.cast(task.getExtension()));
            }
        }
        return result;
    }

    // 出纳待办理：付款方向安排；退款待办挂费用申请单（AdvanceRefundTask），不进本列表（REV-EXP-56）
    @Transactional(readOnly = true)
    public List<EntityTask<FundArrangement>> myPendingArrangements() {
        Map<Long, EntityTask<FundArrangement>> unique = new LinkedHashMap<>();
        for (TSKTask task : myProcessingTasks()) {
            if (task.getExtension() instanceof ArrangementPendingTask pending) {
                FundArrangement arrangement = pending.getFundArrangement();
                if (arrangement != null && Boolean.TRUE.equals(arrangement.isPending())) {
                    unique.putIfAbsent(arrangement.getId(), new EntityTask<>(task, arrangement));
                }
            }
        }
        return new ArrayList<>(unique.values());
    }

    // 待匹配：已执行确认且尚未匹配的安排；付款安排此时已成立放款/补付，退款安排仍待确认到账
    @Transactional(readOnly = true)
    public List<EntityTask<FundArrangement>> myMatchingArrangements() {
        Map<Long, EntityTask<FundArrangement>> unique = new LinkedHashMap<>();
        for (TSKTask task : myProcessingTasks()) {
            if (task.getExtension() instanceof ArrangementMatchingTask matching) {
                FundArrangement arrangement = matching.getFundArrangement();
                if (arrangement != null && Boolean.TRUE.equals(arrangement.isDeclared())) {
                    unique.putIfAbsent(arrangement.getId(), new EntityTask<>(task, arrangement));
                }
            }
        }
        return new ArrayList<>(unique.values());
    }

    // 备用金申请：草稿待提交与驳回待修改都算「有事可办」
    @Transactional(readOnly = true)
    public List<EntityTask<ExpenseApplication>> myAdvanceApplications() {
        Map<Long, EntityTask<ExpenseApplication>> unique = new LinkedHashMap<>();
        for (TSKTask task : myProcessingTasks()) {
            ExpenseApplication application = applicationOf(task.getExtension());
            if (application != null && isApplicationActionable(application)) {
                unique.putIfAbsent(application.getId(), new EntityTask<>(task, application));
            }
        }
        return new ArrayList<>(unique.values());
    }

    // 备用金退款待办理（UC-01-03 步骤 4–5、REV-EXP-56）：退款安排成立即建，借款人声明「已办理」即结束。
    // 归属是借款员工本人，与发起人无关——财务代发起时本人也在自己的待办里看到。
    @Transactional(readOnly = true)
    public List<EntityTask<ExpenseApplication>> myRefundSettlements() {
        Map<Long, EntityTask<ExpenseApplication>> unique = new LinkedHashMap<>();
        for (TSKTask task : myProcessingTasks()) {
            if (task.getExtension() instanceof AdvanceRefundTask refund) {
                ExpenseApplication application = refund.getExpenseApplication();
                if (application != null) {
                    unique.putIfAbsent(application.getId(), new EntityTask<>(task, application));
                }
            }
        }
        return new ArrayList<>(unique.values());
    }

    // 报销单填报：草稿待提交与驳回待修改；直报与备用金填报共用同一取数
    @Transactional(readOnly = true)
    public List<EntityTask<ReimbursementOrder>> myFilingOrders() {
        Map<Long, EntityTask<ReimbursementOrder>> unique = new LinkedHashMap<>();
        for (TSKTask task : myProcessingTasks()) {
            ReimbursementOrder order = filingOf(task.getExtension());
            if (order != null && Boolean.TRUE.equals(order.isDraft())) {
                unique.putIfAbsent(order.getId(), new EntityTask<>(task, order));
            }
        }
        return new ArrayList<>(unique.values());
    }

    // ---- 流程任务（process 的 registTask） ----

    // 本人名下在办、且尚未出结论的备用金审批
    @Transactional(readOnly = true)
    public List<EntityTask<ExpenseApplicationApproval>> myAdvanceApprovals() {
        List<EntityTask<ExpenseApplicationApproval>> result = new ArrayList<>();
        for (TSKTask task : myProcessingTasks()) {
            if (processOf(task) instanceof ExpenseApplicationApproval approval
                    && "PENDING".equals(approval.getOutcome())) {
                result.add(new EntityTask<>(task, approval));
            }
        }
        return result;
    }

    // 本人名下在办、且尚未出结论的报销审批
    @Transactional(readOnly = true)
    public List<EntityTask<ReimbursementApproval>> myReimbursementApprovals() {
        List<EntityTask<ReimbursementApproval>> result = new ArrayList<>();
        for (TSKTask task : myProcessingTasks()) {
            if (processOf(task) instanceof ReimbursementApproval approval
                    && "PENDING".equals(approval.getOutcome())) {
                result.add(new EntityTask<>(task, approval));
            }
        }
        return result;
    }

    private ExpenseApplication applicationOf(TSKTaskExtension extension) {
        if (extension instanceof AdvanceDraftTask draft) {
            return draft.getExpenseApplication();
        }
        if (extension instanceof AdvanceRevisionTask revision) {
            return revision.getExpenseApplication();
        }
        return null;
    }

    private ReimbursementOrder filingOf(TSKTaskExtension extension) {
        if (extension instanceof FilingDraftTask draft) {
            return draft.getReimbursementOrder();
        }
        if (extension instanceof FilingRevisionTask revision) {
            return revision.getReimbursementOrder();
        }
        return null;
    }

    private Long idOf(Object target) {
        if (target instanceof FundArrangement arrangement) {
            return arrangement.getId();
        }
        if (target instanceof ExpenseApplication application) {
            return application.getId();
        }
        if (target instanceof ReimbursementOrder order) {
            return order.getId();
        }
        return null;
    }

    // 「有事可办」= 草稿可编辑，或被驳回可修订/作废；驳回后的形式不可编辑，
    // 但修订、作废入口仍由 Actions 给出（UC-01-01 V3），不能因此把待办漏掉。
    private boolean isApplicationActionable(ExpenseApplication application) {
        if (application.getCurrentProposal() == null) {
            return false;
        }
        ApplicationForm form = application.getCurrentProposal().form();
        if (Boolean.TRUE.equals(form.isEditable())) {
            return true;
        }
        return form instanceof AdvanceApplicationForm advance && Boolean.TRUE.equals(advance.isRejected());
    }
}
