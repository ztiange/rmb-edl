package rmb.app.core.workflow;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import edu.fudan.langlab.domain.task.TSKTask;
import rmb.domain.authorder.AdvanceDraftTask;
import rmb.domain.authorder.AdvanceRevisionTask;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.fundexecution.ArrangementMatchingTask;
import rmb.domain.fundexecution.ArrangementPendingTask;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.reimbursement.FilingDraftTask;
import rmb.domain.reimbursement.FilingRevisionTask;
import rmb.domain.reimbursement.ReimbursementOrder;

/**
 * 统一待办取数（task-driven）：页面工作台与助手通道都只从任务表读「本人在办什么」。
 *
 * 待办统一落 TSKTask 后，各模块的 pending/declared、草稿/驳回状态只表达业务进度，
 * 不再充当待办列表——两次口径的分叉由「只有任务表能回答待办」消除。
 * 归属一律读流程启动时快照的 TSKTaskOwner（{@link ApprovalTaskQuery}），不按当前职责实时过滤。
 */
@Component
public class DomainTaskQuery {

    @Autowired
    private ApprovalTaskQuery approvalTaskQuery;

    // 本人名下仍在办、且扩展类型匹配的任务（跨全部任务类型共用一份归属判定）
    @Transactional(readOnly = true)
    public <E> List<E> myTasksOf(Class<E> extensionType) {
        List<E> result = new ArrayList<>();
        for (TSKTask task : approvalTaskQuery.myProcessingTasks()) {
            if (extensionType.isInstance(task.getExtension())) {
                result.add(extensionType.cast(task.getExtension()));
            }
        }
        return result;
    }

    // 出纳待办理：付款方向安排（退款由借款员工本人声明，不进现金出纳的待办）
    @Transactional(readOnly = true)
    public List<FundArrangement> myPendingArrangements() {
        Map<Long, FundArrangement> unique = new LinkedHashMap<>();
        for (ArrangementPendingTask task : myTasksOf(ArrangementPendingTask.class)) {
            FundArrangement arrangement = task.getFundArrangement();
            if (arrangement != null && Boolean.TRUE.equals(arrangement.isPending())) {
                unique.putIfAbsent(arrangement.getId(), arrangement);
            }
        }
        return new ArrayList<>(unique.values());
    }

    // 待匹配：已声明「已办理」且尚未匹配的安排
    @Transactional(readOnly = true)
    public List<FundArrangement> myMatchingArrangements() {
        Map<Long, FundArrangement> unique = new LinkedHashMap<>();
        for (ArrangementMatchingTask task : myTasksOf(ArrangementMatchingTask.class)) {
            FundArrangement arrangement = task.getFundArrangement();
            if (arrangement != null && Boolean.TRUE.equals(arrangement.isDeclared())) {
                unique.putIfAbsent(arrangement.getId(), arrangement);
            }
        }
        return new ArrayList<>(unique.values());
    }

    // 备用金申请：草稿待提交与驳回待修改都算「有事可办」
    @Transactional(readOnly = true)
    public List<ExpenseApplication> myAdvanceApplications() {
        Map<Long, ExpenseApplication> unique = new LinkedHashMap<>();
        for (AdvanceDraftTask task : myTasksOf(AdvanceDraftTask.class)) {
            ExpenseApplication application = task.getExpenseApplication();
            if (application != null && isApplicationEditable(application)) {
                unique.putIfAbsent(application.getId(), application);
            }
        }
        for (AdvanceRevisionTask task : myTasksOf(AdvanceRevisionTask.class)) {
            ExpenseApplication application = task.getExpenseApplication();
            if (application != null && isApplicationEditable(application)) {
                unique.putIfAbsent(application.getId(), application);
            }
        }
        return new ArrayList<>(unique.values());
    }

    // 报销单填报：草稿待提交与驳回待修改；直报与备用金填报共用同一取数
    @Transactional(readOnly = true)
    public List<ReimbursementOrder> myFilingOrders() {
        Map<Long, ReimbursementOrder> unique = new LinkedHashMap<>();
        for (FilingDraftTask task : myTasksOf(FilingDraftTask.class)) {
            ReimbursementOrder order = task.getReimbursementOrder();
            if (order != null && Boolean.TRUE.equals(order.isDraft())) {
                unique.putIfAbsent(order.getId(), order);
            }
        }
        for (FilingRevisionTask task : myTasksOf(FilingRevisionTask.class)) {
            ReimbursementOrder order = task.getReimbursementOrder();
            if (order != null && Boolean.TRUE.equals(order.isDraft())) {
                unique.putIfAbsent(order.getId(), order);
            }
        }
        return new ArrayList<>(unique.values());
    }

    private boolean isApplicationEditable(ExpenseApplication application) {
        if (application.getCurrentProposal() == null) {
            return false;
        }
        return Boolean.TRUE.equals(application.getCurrentProposal().form().isEditable());
    }
}
