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
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.domain.authorder.ExpenseApplicationCategory;
import rmb.domain.authorder.ExpenseApplicationCriteria;
import rmb.domain.authorder.ExpenseApplicationDAO;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.fundexecution.MatchGroup;
import rmb.domain.fundexecution.MatchGroupDAO;
import rmb.domain.reimbursement.DirectFilingCriteria;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.organization.Employee;
import rmb.agent.channel.Actions;
import rmb.agent.authorder.ApplicationFacts;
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
    private ExpenseApplicationDAO applicationDAO;

    @Autowired
    private FundArrangementDAO arrangementDAO;

    @Autowired
    private MatchGroupDAO matchGroupDAO;

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private Subjects subjects;

    @Autowired
    private Actions actions;

    @Autowired
    private ApplicationFacts applicationFacts;

    @Autowired
    private FilingFacts filingFacts;

    @Autowired
    private ApprovalController approvals;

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
        items.addAll(approvalWork(accountId));
        items.addAll(arrangementWork(accountId));
        return new Facts.Work(java.time.Instant.now().toString(), items);
    }

    // 员工侧：只有草稿与已驳回才「有事可办」，其余状态在 detail 里给出卡点原因
    private List<Facts.WorkItem> applicationWork(String accountId, Employee employee) {
        List<Facts.WorkItem> items = new ArrayList<>();
        if (!allowed(accountId, Permissions.AUTHORDER, Permissions.APPLY_ADVANCE)) {
            return items;
        }
        ExpenseApplicationCriteria criteria = objectFactory.createQueryCriteria(ExpenseApplicationCriteria.class);
        criteria.setApplicantId(employee.getId());
        criteria.setCategory(ExpenseApplicationCategory.advance);
        criteria.addDESC("id");
        criteria.setStart(0);
        criteria.setLimit(WORK_LIMIT);
        for (ExpenseApplication application : criteria.list()) {
            Facts.Application fact = applicationFacts.of(application);
            Facts.Actions available = actions.forApplication(application);
            if (available.actions().isEmpty()) {
                continue;
            }
            items.add(new Facts.WorkItem("expenseApplication", application.getId(), fact.purpose(),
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
        DirectFilingCriteria criteria = objectFactory.createQueryCriteria(DirectFilingCriteria.class);
        criteria.setApplicantId(employee.getId());
        criteria.setDirectFiling(true);
        criteria.addDESC("id");
        criteria.setStart(0);
        criteria.setLimit(WORK_LIMIT);
        for (ReimbursementOrder order : criteria.list()) {
            Facts.Filing fact = filingFacts.of(order, false);
            if (fact.actions().actions().isEmpty()) {
                continue;
            }
            items.add(new Facts.WorkItem("directFiling", order.getId(), fact.purpose(),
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
        DirectFilingCriteria criteria = objectFactory.createQueryCriteria(DirectFilingCriteria.class);
        criteria.setApplicantId(employee.getId());
        criteria.setDirectFiling(false);
        criteria.addDESC("id");
        criteria.setStart(0);
        criteria.setLimit(WORK_LIMIT);
        for (ReimbursementOrder order : criteria.list()) {
            Facts.Filing fact = filingFacts.of(order, false);
            if (fact.actions().actions().isEmpty()) {
                continue;
            }
            items.add(new Facts.WorkItem("advanceFiling", order.getId(), fact.purpose(),
                    fact.status(), fact.reimburseTotal(), fact.currency(), fact.actions()));
        }
        return items;
    }

    // 审批人侧：只取本人名下在办任务（流程启动时的责任人快照）
    private List<Facts.WorkItem> approvalWork(String accountId) {
        List<Facts.WorkItem> items = new ArrayList<>();
        if (!allowed(accountId, Permissions.AUTHORDER, Permissions.APPROVE_ADVANCE)) {
            return items;
        }
        for (ExpenseApplicationApproval approval : approvals.pendingOwned()) {
            Facts.Approval fact = approvals.factOf(approval);
            items.add(new Facts.WorkItem("advanceApproval", approval.getId(), fact.purpose(),
                    "pending", fact.amount(), fact.currency(), fact.actions()));
        }
        return items;
    }

    // 出纳与资金执行侧：待声明、待匹配与可解除的匹配组
    private List<Facts.WorkItem> arrangementWork(String accountId) {
        List<Facts.WorkItem> items = new ArrayList<>();
        boolean canHandle = allowed(accountId, Permissions.FUNDEXECUTION, Permissions.HANDLE_ARRANGEMENT);
        if (canHandle) {
            for (FundArrangement arrangement : arrangementDAO.pendingArrangements()) {
                if (arrangement.getFundDirection() != FundDirection.payment) {
                    continue;
                }
                items.add(arrangementItem(arrangement));
            }
            for (FundArrangement arrangement : arrangementDAO.declaredArrangements()) {
                items.add(arrangementItem(arrangement));
            }
        }
        if (allowed(accountId, Permissions.FUNDEXECUTION, Permissions.RELEASE_MATCH)) {
            for (MatchGroup matchGroup : matchGroupDAO.activeMatches()) {
                Facts.Match fact = fundFacts.of(matchGroup);
                items.add(new Facts.WorkItem("matchGroup", matchGroup.getId(),
                        "匹配组 " + matchGroup.getId(), "active", fact.netAmount(), fact.currency(),
                        fact.actions()));
            }
        }
        return items;
    }

    private Facts.WorkItem arrangementItem(FundArrangement arrangement) {
        Facts.Arrangement fact = fundFacts.of(arrangement);
        String status = "matched".equals(fact.status()) ? "matched" : fact.status();
        return new Facts.WorkItem("fundArrangement", arrangement.getId(), fact.sourceDescription(),
                status, fact.amount(), fact.currency(), fact.actions());
    }

    private boolean allowed(String accountId, String resource, String action) {
        return Boolean.TRUE.equals(accountDAO.isAllowed(accountId, resource, action));
    }
}
