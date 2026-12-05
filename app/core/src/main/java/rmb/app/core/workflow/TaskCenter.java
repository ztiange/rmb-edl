package rmb.app.core.workflow;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.List;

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
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.domain.reimbursement.ReimbursementApproval;

/**
 * 统一任务中心：待办是否存在只由任务系统回答。
 *
 * 流程任务与 Case 任务本来就是同一张表的两行 {@link TSKTask}——壳、负责人、状态、生成时间
 * 都由运行时统一维护，差异只在扩展类型与业务目标的取得方式。因此清单只读任务壳，
 * 业务金额、可办动作、业务状态一律留给按 taskId 打开的详情入口：
 * <ul>
 *   <li>流程任务：扩展是 {@code ProcessTaskExtension}，目标经流程实例取得；</li>
 *   <li>Case 任务：扩展保存 Case 声明与业务目标标识，目标按类型重新加载。</li>
 * </ul>
 * 任务归属一律读流程启动时快照的 {@code TSKTaskOwner}（{@link ApprovalTaskQuery}），
 * 不按当前职责实时过滤（UC-11-05 V1、WF-R6）；权限只闸住详情与办理，不闸住清单。
 */
@Component
public class TaskCenter {

    @Autowired
    private ApprovalTaskQuery approvalTaskQuery;

    @Autowired
    private IObjectFactory objectFactory;

    /** 一条在办任务的任务壳事实；业务详情与可办动作由详情入口按 taskId 另外加载。 */
    public record TaskItem(Long taskId, String taskType, String taskName, String description,
            String status, Date since, String sourceKind, String targetType, Long targetId,
            String declaration) {
    }

    // 本人名下仍在办的全部任务（流程任务 + 实体任务）
    @Transactional(readOnly = true)
    public List<TSKTask> myProcessingTasks() {
        return approvalTaskQuery.myProcessingTasks();
    }

    /**
     * 本人名下在办任务的任务壳清单：一次查询取数，不按业务类型分流、不加载业务对象、
     * 不按业务状态二次筛选，同一业务对象上的多条任务各占一行。
     */
    @Transactional(readOnly = true)
    public List<TaskItem> myTaskItems() {
        List<TaskItem> items = new ArrayList<>();
        for (TSKTask task : myProcessingTasks()) {
            items.add(itemOf(task));
        }
        items.sort(Comparator.comparing(TaskItem::since, Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(TaskItem::taskId));
        return items;
    }

    // 本人名下在办的任务；不是本人名下或已结束的任务一律按「不存在」处理
    @Transactional(readOnly = true)
    public TSKTask myTask(Long taskId) {
        if (taskId == null) {
            return null;
        }
        for (TSKTask task : myProcessingTasks()) {
            if (taskId.equals(task.getId())) {
                return task;
            }
        }
        return null;
    }

    public TaskItem itemOf(TSKTask task) {
        TSKTaskExtension extension = task.getExtension();
        String sourceKind = "case";
        String targetType = null;
        Long targetId = null;
        String declaration = null;
        if (extension instanceof ProcessTaskExtension processExtension) {
            BusinessProcess process = processExtension.getBusinessProcess();
            sourceKind = "process";
            targetType = process == null ? null : process.getClass().getName();
            targetId = process == null ? null : process.getId();
        } else if (extension instanceof CaseTaskExtension caseTask) {
            targetType = caseTask.getTargetType();
            targetId = caseTask.getTargetId();
            declaration = caseTask.getDeclarationName();
        }
        return new TaskItem(task.getId(), taskTypeOf(task), task.getTaskName(), task.getDescription(),
                task.getStatus() == null ? null : task.getStatus().name(), task.getGenDate(),
                sourceKind, targetType, targetId, declaration);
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

    /** Case 任务声明时的业务目标；类型不符或目标已不存在时返回 null。 */
    public <E extends IModelObject> E targetOf(TSKTask task, Class<E> type) {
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
}
