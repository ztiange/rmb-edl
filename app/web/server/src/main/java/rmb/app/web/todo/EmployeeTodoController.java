package rmb.app.web.todo;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import rmb.app.auth.Permissions;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.core.workflow.TaskCenter;
import rmb.app.reimbursement.FilingView;
import rmb.app.support.AdvanceApplicationStatus;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.expenseaccount.ExpenseCurrentAccount;
import rmb.domain.expenseaccount.ExpenseCurrentAccountDAO;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.ReimbursementOrder;

/**
 * 员工侧待办：备用金申请与报销单的草稿/驳回待办，统一待办页据此与审批、资金、退款并列展示。
 *
 * 取数以任务表为准（REV-EXP-53）：草稿、驳回的任务归属都是申请人本人；单据状态只用于卡片文案。
 * 权限按单类型分别判断——直报与备用金填报分开授权，没有对应权限的待办不返回。
 */
@RestController
@RequestMapping("/api/todo")
public class EmployeeTodoController {

    // 卡片只带办理所需的少量事实；具体材料在各自业务页维护
    public record EmployeeTodoItem(Long taskId, String taskType, String objectType, Long objectId,
            String title, String status, String statusLabel,
            BigDecimal amount, String currency, Date since) {
    }

    @Autowired
    private TaskCenter taskCenter;

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private ExpenseCurrentAccountDAO expenseCurrentAccountDAO;

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private FilingView filingView;

    @GetMapping("/employee")
    @Transactional(readOnly = true)
    public Map<String, Object> employee() {
        Employee employee = systemUserService.requireEmployee();
        String accountId = systemUserService.currentAccountId();

        List<EmployeeTodoItem> items = new ArrayList<>();
        if (allowed(accountId, Permissions.AUTHORDER, Permissions.APPLY_ADVANCE)) {
            addAdvanceApplications(items);
        }
        if (allowed(accountId, Permissions.REIMBURSEMENT, Permissions.FILE_ADVANCE)
                || allowed(accountId, Permissions.AUTHORDER, Permissions.SETTLE_ADVANCE)) {
            addAdvanceBalanceOptions(items);
        }
        if (allowed(accountId, Permissions.REIMBURSEMENT, Permissions.FILE_DIRECT)
                || allowed(accountId, Permissions.REIMBURSEMENT, Permissions.FILE_ADVANCE)) {
            addFilingOrders(items, accountId);
        }
        return Map.of("items", items, "total", items.size(), "employeeId", employee.getEmployeeId());
    }

    // 备用金申请的草稿待提交与被驳回待修改（UC-01-01 步骤 1、V2、V3）
    private void addAdvanceApplications(List<EmployeeTodoItem> items) {
        for (TaskCenter.EntityTask<AdvanceApplication> task : taskCenter.myAdvanceApplications()) {
            AdvanceApplication application = task.target();
            ApplicationProposal proposal = application.getCurrentProposal();
            String status = AdvanceApplicationStatus.of(application);
            BigDecimal amount = proposal == null || proposal.getAmount() == null ? null
                    : proposal.getAmount().getAmount();
            items.add(new EmployeeTodoItem(
                    task.task().getId(),
                    taskCenter.taskTypeOf(task.task()),
                    "advanceApplication",
                    application.getId(),
                    proposal == null ? null : proposal.getPurpose(),
                    status,
                    AdvanceApplicationStatus.labelOf(status),
                    amount,
                    proposal == null || proposal.getAmount() == null ? null : proposal.getAmount().getCurrency(),
                    task.task().getGenDate()));
        }
    }

    // 一项申请仍是唯一事项：申请人不立即选择时，不塞一张空白报销单，只看一个二选一待办。
    private void addAdvanceBalanceOptions(List<EmployeeTodoItem> items) {
        for (TaskCenter.EntityTask<AdvanceApplication> task : taskCenter.myAdvanceBalanceOptions()) {
            AdvanceApplication application = task.target();
            ApplicationProposal proposal = application.getEffectiveProposal();
            ExpenseCurrentAccount account = expenseCurrentAccountDAO.findByApplication(
                    application.getId(), AdvanceApplication.class.getName());
            items.add(new EmployeeTodoItem(
                    task.task().getId(),
                    taskCenter.taskTypeOf(task.task()),
                    "advanceBalance",
                    application.getId(),
                    proposal == null ? null : proposal.getPurpose(),
                    "disbursed",
                    "待选择：继续报销或发起结清",
                    account == null || account.getBalance() == null ? null : account.getBalance().getAmount(),
                    account == null || account.getBalance() == null ? null : account.getBalance().getCurrency(),
                    task.task().getGenDate()));
        }
    }

    // 直报与备用金填报共用报销单待办；按单类型核对对应填报权限（UC-02-02、UC-02-03）
    private void addFilingOrders(List<EmployeeTodoItem> items, String accountId) {
        boolean direct = allowed(accountId, Permissions.REIMBURSEMENT, Permissions.FILE_DIRECT);
        boolean advance = allowed(accountId, Permissions.REIMBURSEMENT, Permissions.FILE_ADVANCE);
        for (TaskCenter.EntityTask<ReimbursementOrder> task : taskCenter.myFilingOrders()) {
            ReimbursementOrder order = task.target();
            boolean isDirect = Boolean.TRUE.equals(order.getDirectFiling());
            if (isDirect ? !direct : !advance) {
                continue;
            }
            FilingView.FilingDto dto = filingView.toDto(order, false);
            items.add(new EmployeeTodoItem(
                    task.task().getId(),
                    taskCenter.taskTypeOf(task.task()),
                    isDirect ? "directFiling" : "advanceFiling",
                    order.getId(),
                    dto.purpose(),
                    dto.status(),
                    dto.statusLabel(),
                    dto.reimburseTotal(),
                    dto.currency(),
                    task.task().getGenDate()));
        }
    }

    private boolean allowed(String accountId, String resource, String action) {
        return Boolean.TRUE.equals(accountDAO.isAllowed(accountId, resource, action));
    }
}
