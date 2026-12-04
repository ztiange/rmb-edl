package rmb.agent.workflow;

import java.util.ArrayList;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.Permissions;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.fundexecution.MatchGroup;
import rmb.domain.fundexecution.MatchGroupDAO;
import rmb.domain.reimbursement.DirectFilingCriteria;
import rmb.domain.reimbursement.ReimbursementApproval;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.organization.Employee;
import rmb.agent.channel.Actions;
import rmb.agent.authorder.ApplicationFacts;
import rmb.agent.authorder.RefundSettlementFacts;
import rmb.agent.channel.Facts;
import rmb.agent.reimbursement.FilingFacts;
import rmb.agent.fundexecution.FundFacts;
import rmb.agent.channel.Subjects;

/**
 * 统一待办（任务驱动）：助手先看「现在有哪些事要办」，再看每件事能办什么。
 *
 * 待办不是新模型概念，只是各模块在办事实的投影（plan §6）。按当前人拥有的权限取数：
 * 没有审批权限的人看不到别人的审批待办，因此这个端点不需要按角色分路径。
 * 每条待办都带服务端算好的 actions（D4/D9），助手不自行从状态推断下一步。
 */
@RestController
@RequestMapping("/api/agent")
public class WorkController {

    private static final int WORK_LIMIT = 50;

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private FundArrangementDAO arrangementDAO;

    @Autowired
    private MatchGroupDAO matchGroupDAO;

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private rmb.app.core.workflow.TaskCenter taskCenter;

    @Autowired
    private Subjects subjects;

    @Autowired
    private Actions actions;

    @Autowired
    private ApplicationFacts applicationFacts;

    @Autowired
    private RefundSettlementFacts refundSettlementFacts;

    @Autowired
    private FilingFacts filingFacts;

    @Autowired
    private ApprovalController approvals;

    @Autowired
    private FilingApprovalController filingApprovals;

    @Autowired
    private FundFacts fundFacts;

    @GetMapping("/work")
    @RequiresAgentScope(AgentScopes.READ)
    @Transactional(readOnly = true)
    public Facts.Work work() {
        String accountId = subjects.accountId();
        Employee employee = subjects.requireEmployee();
        List<Facts.WorkItem> items = new ArrayList<>();
        items.addAll(applicationWork(accountId, employee));
        items.addAll(filingWork(accountId, employee));
        items.addAll(advanceFilingWork(accountId, employee));
        items.addAll(advanceBalanceWork(accountId));
        items.addAll(approvalWork(accountId));
        items.addAll(arrangementWork(accountId));
        items.addAll(refundWork(accountId));
        return new Facts.Work(java.time.Instant.now().toString(), items);
    }

    // 备用金余额二选一：申请本身没有活动报销、没有退款安排时，承担员工侧任务驱动入口。
    private List<Facts.WorkItem> advanceBalanceWork(String accountId) {
        List<Facts.WorkItem> items = new ArrayList<>();
        boolean canFile = allowed(accountId, Permissions.REIMBURSEMENT, Permissions.FILE_ADVANCE);
        boolean canSettle = allowed(accountId, Permissions.AUTHORDER, Permissions.SETTLE_ADVANCE);
        if (!canFile && !canSettle) {
            return items;
        }
        for (rmb.app.core.workflow.TaskCenter.EntityTask<AdvanceApplication> task
                : taskCenter.myAdvanceBalanceOptions()) {
            AdvanceApplication application = task.target();
            Facts.Application fact = applicationFacts.of(application);
            Facts.Actions available = actions.forAdvanceBalance(application);
            if (available.actions().isEmpty()) {
                continue;
            }
            items.add(new Facts.WorkItem(task.task().getId(), taskCenter.taskTypeOf(task.task()),
                    "advanceBalance", application.getId(), fact.purpose(), "pending",
                    fact.amount(), fact.currency(), available));
        }
        return items;
    }

    // 员工侧：只有草稿与已驳回才「有事可办」，其余状态在 detail 里给出卡点原因
    private List<Facts.WorkItem> applicationWork(String accountId, Employee employee) {
        List<Facts.WorkItem> items = new ArrayList<>();
        if (!allowed(accountId, Permissions.AUTHORDER, Permissions.APPLY_ADVANCE)) {
            return items;
        }
        for (rmb.app.core.workflow.TaskCenter.EntityTask<AdvanceApplication> task : taskCenter.myAdvanceApplications()) {
            AdvanceApplication application = task.target();
            Facts.Application fact = applicationFacts.of(application);
            Facts.Actions available = actions.forApplication(application);
            if (available.actions().isEmpty()) {
                continue;
            }
            items.add(new Facts.WorkItem(task.task().getId(), taskCenter.taskTypeOf(task.task()),
                    "expenseApplication", application.getId(), fact.purpose(),
                    fact.status(), fact.amount(), fact.currency(), available));
        }
        return items;
    }


    // 直报填报：只有草稿与驳回后可办，其余状态在 detail 里给卡点原因
    private List<Facts.WorkItem> filingWork(String accountId, Employee employee) {
        List<Facts.WorkItem> items = new ArrayList<>();
        if (!allowed(accountId, Permissions.REIMBURSEMENT, Permissions.FILE_DIRECT)) {
            return items;
        }
        for (rmb.app.core.workflow.TaskCenter.EntityTask<ReimbursementOrder> task : taskCenter.myFilingOrders()) {
            ReimbursementOrder order = task.target();
            if (!Boolean.TRUE.equals(order.getDirectFiling())) {
                continue;
            }
            Facts.Filing fact = filingFacts.of(order, false);
            if (fact.actions().actions().isEmpty()) {
                continue;
            }
            items.add(new Facts.WorkItem(task.task().getId(), taskCenter.taskTypeOf(task.task()),
                    "directFiling", order.getId(), fact.purpose(),
                    fact.status(), fact.reimburseTotal(), fact.currency(), fact.actions()));
        }
        return items;
    }


    // 备用金填报：与直报同一套状态与动作，只是类别不同
    private List<Facts.WorkItem> advanceFilingWork(String accountId, Employee employee) {
        List<Facts.WorkItem> items = new ArrayList<>();
        if (!allowed(accountId, Permissions.REIMBURSEMENT, Permissions.FILE_ADVANCE)) {
            return items;
        }
        for (rmb.app.core.workflow.TaskCenter.EntityTask<ReimbursementOrder> task : taskCenter.myFilingOrders()) {
            ReimbursementOrder order = task.target();
            if (!Boolean.FALSE.equals(order.getDirectFiling())) {
                continue;
            }
            Facts.Filing fact = filingFacts.of(order, false);
            if (fact.actions().actions().isEmpty()) {
                continue;
            }
            items.add(new Facts.WorkItem(task.task().getId(), taskCenter.taskTypeOf(task.task()),
                    "advanceFiling", order.getId(), fact.purpose(),
                    fact.status(), fact.reimburseTotal(), fact.currency(), fact.actions()));
        }
        return items;
    }

    // 审批人侧：只取本人名下在办任务（流程启动时的责任人快照）；备用金申请审批与报销审批各按自己的权限取数
    private List<Facts.WorkItem> approvalWork(String accountId) {
        List<Facts.WorkItem> items = new ArrayList<>();
        if (allowed(accountId, Permissions.AUTHORDER, Permissions.APPROVE_ADVANCE)) {
            for (rmb.app.core.workflow.TaskCenter.EntityTask<ExpenseApplicationApproval> task : taskCenter.myAdvanceApprovals()) {
                ExpenseApplicationApproval approval = task.target();
                Facts.Approval fact = approvals.factOf(approval);
                items.add(new Facts.WorkItem(task.task().getId(), taskCenter.taskTypeOf(task.task()),
                        "advanceApproval", approval.getId(), fact.purpose(),
                        "pending", fact.amount(), fact.currency(), fact.actions()));
            }
        }
        if (allowed(accountId, Permissions.REIMBURSEMENT, Permissions.APPROVE_FILING)) {
            for (rmb.app.core.workflow.TaskCenter.EntityTask<ReimbursementApproval> task : taskCenter.myReimbursementApprovals()) {
                ReimbursementApproval approval = task.target();
                Facts.Approval fact = filingApprovals.factOf(approval);
                items.add(new Facts.WorkItem(task.task().getId(), taskCenter.taskTypeOf(task.task()),
                        "reimbursementApproval", approval.getId(), fact.purpose(),
                        "pending", fact.amount(), fact.currency(), fact.actions()));
            }
        }
        return items;
    }

    // 出纳与资金执行侧：待声明、待匹配与可解除的匹配组
    private List<Facts.WorkItem> arrangementWork(String accountId) {
        List<Facts.WorkItem> items = new ArrayList<>();
        boolean canHandle = allowed(accountId, Permissions.FUNDEXECUTION, Permissions.HANDLE_ARRANGEMENT);
        if (canHandle) {
            for (rmb.app.core.workflow.TaskCenter.EntityTask<FundArrangement> task : taskCenter.myPendingArrangements()) {
                FundArrangement arrangement = task.target();
                if (arrangement.getFundDirection() != FundDirection.payment) {
                    continue;
                }
                items.add(arrangementItem(task));
            }
            for (rmb.app.core.workflow.TaskCenter.EntityTask<FundArrangement> task : taskCenter.myMatchingArrangements()) {
                items.add(arrangementItem(task));
            }
        }
        if (allowed(accountId, Permissions.FUNDEXECUTION, Permissions.RELEASE_MATCH)) {
            for (MatchGroup matchGroup : matchGroupDAO.activeMatches()) {
                Facts.Match fact = fundFacts.of(matchGroup);
                items.add(new Facts.WorkItem(null, "matchGroup", "matchGroup", matchGroup.getId(),
                        "匹配组 " + matchGroup.getId(), "active", fact.netAmount(), fact.currency(),
                        fact.actions()));
            }
        }
        return items;
    }

    private Facts.WorkItem arrangementItem(rmb.app.core.workflow.TaskCenter.EntityTask<FundArrangement> task) {
        FundArrangement arrangement = task.target();
        Facts.Arrangement fact = fundFacts.of(arrangement);
        String status = "matched".equals(fact.status()) ? "matched" : fact.status();
        return new Facts.WorkItem(task.task().getId(), taskCenter.taskTypeOf(task.task()),
                "fundArrangement", arrangement.getId(), fact.sourceDescription(),
                status, fact.amount(), fact.currency(), fact.actions());
    }

    // 员工侧备用金退款待办：退款安排成立即建，借款人声明「已办理」即结束（UC-01-03、REV-EXP-56）。
    // 声明入口在 /api/agent/advance-settlements/{id}/declare；出纳的付款待办理在 arrangementWork。
    private List<Facts.WorkItem> refundWork(String accountId) {
        List<Facts.WorkItem> items = new ArrayList<>();
        if (!allowed(accountId, Permissions.AUTHORDER, Permissions.SETTLE_ADVANCE)) {
            return items;
        }
        for (rmb.app.core.workflow.TaskCenter.EntityTask<AdvanceApplication> task : taskCenter.myRefundSettlements()) {
            AdvanceApplication application = task.target();
            FundArrangement refund = arrangementDAO.findRefundBySource(application.getId(),
                    AdvanceApplication.class.getName());
            if (refund == null || !Boolean.TRUE.equals(refund.isPending())) {
                continue;
            }
            Facts.RefundSettlement fact = refundSettlementFacts.of(application, refund, task.task().getGenDate());
            items.add(new Facts.WorkItem(task.task().getId(), taskCenter.taskTypeOf(task.task()),
                    "advanceSettlement", application.getId(), fact.purpose(), "pending",
                    fact.amount(), fact.currency(), fact.actions()));
        }
        return items;
    }

    private boolean allowed(String accountId, String resource, String action) {
        return Boolean.TRUE.equals(accountDAO.isAllowed(accountId, resource, action));
    }
}
