package rmb.app.core.workflow;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import edu.fudan.langlab.domain.caseplan.CaseTaskExtension;
import edu.fudan.langlab.domain.task.ProcessTaskExtension;
import edu.fudan.langlab.domain.task.TSKTask;
import edu.fudan.langlab.domain.task.TSKTaskExtension;
import edu.fudan.langlab.domain.workflow.BusinessProcess;
import edu.fudan.mylang.pf.IModelObject;
import edu.fudan.mylang.pf.IObjectFactory;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.reimbursement.ReimbursementApproval;
import rmb.domain.reimbursement.ReimbursementOrder;

/**
 * 统一任务中心：流程任务与 Case 任务在同一个视图里取数。
 *
 * 两者本来就是同一张表的两行 {@link TSKTask}——壳、负责人、状态、生成时间都由运行时统一维护，
 * 差异只在扩展类型与业务目标的取得方式。本类把差异收在这里，对调用方只暴露
 * 「任务 + 业务目标 + 稳定任务类型」一种形状：
 * <ul>
 *   <li>流程任务：扩展是 {@code ProcessTaskExtension}，目标经流程实例取得；</li>
 *   <li>Case 任务：扩展保存 Case 声明与业务目标标识，目标按类型重新加载。</li>
 * </ul>
 * 任务归属一律读流程启动时快照的 {@code TSKTaskOwner}（{@link ApprovalTaskQuery}），
 * 不按当前职责实时过滤（UC-11-05 V1、WF-R6）。
 */
@Component
public class TaskCenter {

    @Autowired
    private ApprovalTaskQuery approvalTaskQuery;

    @Autowired
    private IObjectFactory objectFactory;

    /** 一条任务及其业务目标；流程任务与 Case 任务共用这一形状。 */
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

    // 稳定任务类型：Case 声明映射到既有公共 API，未知声明回落到运行时类型。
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
        if (extension instanceof CaseTaskExtension caseTask) {
            return publicTaskType(caseTask.getDeclarationName());
        }
        return extension == null ? "unknown" : extension.getTaskType();
    }

    // 业务目标标识：流程任务取流程实例，Case 任务取声明时的目标实体。
    public Long targetIdOf(TSKTask task) {
        TSKTaskExtension extension = task.getExtension();
        if (extension instanceof ProcessTaskExtension processExtension) {
            BusinessProcess process = processExtension.getBusinessProcess();
            return process == null ? null : process.getId();
        }
        if (extension instanceof CaseTaskExtension caseTask) {
            return caseTask.getTargetId();
        }
        return null;
    }

    // ---- Case 任务 ----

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

    // 出纳待办理：付款方向安排；退款待办挂费用申请单，不进本列表（REV-EXP-56）。
    @Transactional(readOnly = true)
    public List<EntityTask<FundArrangement>> myPendingArrangements() {
        Map<Long, EntityTask<FundArrangement>> unique = new LinkedHashMap<>();
        for (TSKTask task : myProcessingTasks()) {
            if (!hasDeclaration(task, "ArrangementPendingTask")) {
                continue;
            }
            FundArrangement arrangement = targetOf(task, FundArrangement.class);
            if (arrangement != null && Boolean.TRUE.equals(arrangement.isPending())) {
                unique.putIfAbsent(arrangement.getId(), new EntityTask<>(task, arrangement));
            }
        }
        return new ArrayList<>(unique.values());
    }

    // 待匹配：已执行确认且尚未匹配的安排；付款安排此时已成立放款/补付，退款安排仍待确认到账
    @Transactional(readOnly = true)
    public List<EntityTask<FundArrangement>> myMatchingArrangements() {
        Map<Long, EntityTask<FundArrangement>> unique = new LinkedHashMap<>();
        for (TSKTask task : myProcessingTasks()) {
            if (!hasDeclaration(task, "ArrangementMatchingTask")) {
                continue;
            }
            FundArrangement arrangement = targetOf(task, FundArrangement.class);
            if (arrangement != null && Boolean.TRUE.equals(arrangement.isDeclared())) {
                unique.putIfAbsent(arrangement.getId(), new EntityTask<>(task, arrangement));
            }
        }
        return new ArrayList<>(unique.values());
    }

    // 备用金申请：草稿待提交与驳回待修改都算「有事可办」
    @Transactional(readOnly = true)
    public List<EntityTask<AdvanceApplication>> myAdvanceApplications() {
        Map<Long, EntityTask<AdvanceApplication>> unique = new LinkedHashMap<>();
        for (TSKTask task : myProcessingTasks()) {
            if (!hasDeclaration(task, "AdvanceDraftTask")
                    && !hasDeclaration(task, "AdvanceRevisionTask")) {
                continue;
            }
            AdvanceApplication application = targetOf(task, AdvanceApplication.class);
            if (application != null && isApplicationActionable(application)) {
                unique.putIfAbsent(application.getId(), new EntityTask<>(task, application));
            }
        }
        return new ArrayList<>(unique.values());
    }

    // 备用金退款待办理（UC-01-03 步骤 4–5、REV-EXP-56）：退款安排成立即建，借款人声明「已办理」即结束。
    // 任务挂退款安排，结清入口按其来源返回原备用金申请。
    @Transactional(readOnly = true)
    public List<EntityTask<AdvanceApplication>> myRefundSettlements() {
        Map<Long, EntityTask<AdvanceApplication>> unique = new LinkedHashMap<>();
        for (TSKTask task : myProcessingTasks()) {
            if (!hasDeclaration(task, "AdvanceRefundTask")) {
                continue;
            }
            FundArrangement arrangement = targetOf(task, FundArrangement.class);
            if (arrangement == null || !AdvanceApplication.class.getName().equals(arrangement.getSource().getSource())) {
                continue;
            }
            AdvanceApplication application = objectFactory.get(AdvanceApplication.class, arrangement.getSource().getId());
            if (application != null) {
                unique.putIfAbsent(application.getId(), new EntityTask<>(task, application));
            }
        }
        return new ArrayList<>(unique.values());
    }

    // 备用金余额二选一：继续新建报销单，或发起退款结清（UC-01-03、UC-02-02）。
    @Transactional(readOnly = true)
    public List<EntityTask<AdvanceApplication>> myAdvanceBalanceOptions() {
        Map<Long, EntityTask<AdvanceApplication>> unique = new LinkedHashMap<>();
        for (TSKTask task : myProcessingTasks()) {
            if (!hasDeclaration(task, "AdvanceBalanceTask")) {
                continue;
            }
            AdvanceApplication application = targetOf(task, AdvanceApplication.class);
            if (application != null) {
                unique.putIfAbsent(application.getId(), new EntityTask<>(task, application));
            }
        }
        return new ArrayList<>(unique.values());
    }

    // 报销单填报：草稿待提交与驳回待修改；直报与备用金填报共用同一取数
    @Transactional(readOnly = true)
    public List<EntityTask<ReimbursementOrder>> myFilingOrders() {
        Map<Long, EntityTask<ReimbursementOrder>> unique = new LinkedHashMap<>();
        for (TSKTask task : myProcessingTasks()) {
            if (!hasDeclaration(task, "FilingDraftTask")
                    && !hasDeclaration(task, "FilingRevisionTask")) {
                continue;
            }
            ReimbursementOrder order = targetOf(task, ReimbursementOrder.class);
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

    private boolean hasDeclaration(TSKTask task, String declaration) {
        return task.getExtension() instanceof CaseTaskExtension caseTask
                && declaration.equals(caseTask.getDeclarationName());
    }

    private <E extends IModelObject> E targetOf(TSKTask task, Class<E> type) {
        if (!(task.getExtension() instanceof CaseTaskExtension caseTask)
                || caseTask.getTargetId() == null
                || !type.getName().equals(caseTask.getTargetType())) {
            return null;
        }
        return objectFactory.get(type, caseTask.getTargetId());
    }

    private String publicTaskType(String declaration) {
        return switch (declaration) {
            case "FilingDraftTask" -> "filingDraft";
            case "FilingRevisionTask" -> "filingRevision";
            case "AdvanceDraftTask" -> "advanceDraft";
            case "AdvanceRevisionTask" -> "advanceRevision";
            case "AdvanceRefundTask" -> "advanceRefund";
            case "AdvanceBalanceTask" -> "advanceBalance";
            case "ArrangementPendingTask" -> "arrangementPending";
            case "ArrangementMatchingTask" -> "arrangementMatching";
            default -> declaration;
        };
    }

    // 「有事可办」= 草稿可编辑，或被驳回可修订/作废；驳回后的形式不可编辑，
    // 但修订、作废入口仍由 Actions 给出（UC-01-01 V3），不能因此把待办漏掉。
    private boolean isApplicationActionable(AdvanceApplication application) {
        if (application.getCurrentProposal() == null) {
            return false;
        }
        if (Boolean.TRUE.equals(application.isDraft())) {
            return true;
        }
        return Boolean.TRUE.equals(application.isRejected());
    }
}
