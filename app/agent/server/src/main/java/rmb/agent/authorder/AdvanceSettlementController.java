package rmb.agent.authorder;

import java.util.ArrayList;
import java.util.Date;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpServletRequest;
import rmb.agent.channel.ConfirmInChat;
import rmb.agent.channel.Facts;
import rmb.agent.channel.Subjects;
import rmb.agent.channel.WriteGuard;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.common.ApiRejection;
import rmb.app.core.authorder.AdvanceSettlementCommands;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.app.core.workflow.TaskCenter;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.authorder.integration.AdvanceSettlementService;
import rmb.domain.expenseaccount.ExpenseCurrentAccount;
import rmb.domain.expenseaccount.ExpenseCurrentAccountDAO;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.organization.Employee;

/**
 * 备用金结清：本人发起退款结清（步骤 1–3）与退款待办（步骤 4–5、REV-EXP-56）。
 *
 * 发起按实际往来余额形成退款安排，金额由领域生成、调用方不传；随后为借款员工建立退款待办。
 * 声明「已办理」经领域入口同时结束任务，安排转入出纳的待匹配。
 * 出纳侧的付款待办理仍走 {@code /api/agent/arrangements}，两条待办不混。
 */
@RestController
@RequestMapping("/api/agent/advance-settlements")
public class AdvanceSettlementController {

    private static final String SOURCE = AdvanceApplication.class.getName();

    @Autowired
    private Subjects subjects;

    @Autowired
    private TaskCenter taskCenter;

    @Autowired
    private FundArrangementDAO arrangementDAO;

    @Autowired
    private RefundSettlementFacts facts;

    @Autowired
    private AdvanceSettlementService settlementService;

    @Autowired
    private AdvanceSettlementCommands settlementCommands;

    @Autowired
    private ExpenseCurrentAccountDAO accountDAO;

    @Autowired
    private WriteGuard guard;

    // 本人名下在办的退款待办：任务表为准，已结束的任务不出现（REV-EXP-53）
    @GetMapping
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.SETTLE_ADVANCE)
    @Transactional(readOnly = true)
    public Facts.RefundSettlementList list() {
        subjects.requireEmployee();
        List<Facts.RefundSettlement> items = new ArrayList<>();
        for (TaskCenter.EntityTask<AdvanceApplication> task : taskCenter.myRefundSettlements()) {
            AdvanceApplication application = task.target();
            FundArrangement refund = arrangementDAO.findRefundBySource(application.getId(), SOURCE);
            if (refund == null || !Boolean.TRUE.equals(refund.isPending())) {
                continue;
            }
            items.add(facts.of(application, refund, task.task().getGenDate()));
        }
        return new Facts.RefundSettlementList(java.time.Instant.now().toString(), items);
    }

    @GetMapping("/{applicationId}")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.SETTLE_ADVANCE)
    @Transactional(readOnly = true)
    public Facts.RefundSettlementDetail detail(@PathVariable long applicationId) {
        subjects.requireEmployee();
        AdvanceApplication application = subjects.ownApplication(applicationId);
        return new Facts.RefundSettlementDetail(java.time.Instant.now().toString(),
                facts.of(application, refundOf(application), null));
    }

    // 步骤 1–3：本人按实际往来余额发起退款结清。金额由领域按余额生成，请求体不承载金额（REV-EXP-15）；
    // 落锤动作过确认门：先给摘要，员工认可后才形成退款安排与「备用金退款待办理」待办（REV-EXP-56）。
    @PostMapping("/{applicationId}/refund")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.SETTLE_ADVANCE)
    @Transactional
    public Facts.RefundSettlementDetail initiateRefund(@PathVariable long applicationId, HttpServletRequest request) {
        Employee employee = subjects.requireEmployee();
        AdvanceApplication application = subjects.ownApplication(applicationId);
        ExpenseCurrentAccount account = accountDAO.findByApplication(applicationId, SOURCE);
        // 摘要必须在事实成立前给出，不可退的情形先拒绝，避免 428 里出现 0.00 的应退金额
        requireRefundable(application, account);
        guard.requireConfirmation(request, "initiateRefund", "advanceSettlement", applicationId,
                "发起备用金结清退款", List.of(
                        new ConfirmInChat.Item("备用金申请", "#" + applicationId),
                        new ConfirmInChat.Item("借款员工", employee.getName() + "（" + employee.getEmployeeId() + "）"),
                        new ConfirmInChat.Item("应退金额", moneyText(account)),
                        new ConfirmInChat.Item("发起后", "按实际往来余额形成退款安排，并建立「备用金退款待办理」待办")));
        FundArrangement refund = settlementCommands.initiateRefund(application);
        return new Facts.RefundSettlementDetail(java.time.Instant.now().toString(),
                facts.of(application, refund, null));
    }

    private void requireRefundable(AdvanceApplication application, ExpenseCurrentAccount account) {
        if (account == null || account.getBalance() == null || account.getBalance().getAmount().signum() <= 0) {
            throw ApiRejection.badRequest("REFUND_NOT_AVAILABLE", "当前没有可退余额，不能发起退款结清");
        }
        if (arrangementDAO.findRefundBySource(application.getId(), SOURCE) != null) {
            throw ApiRejection.badRequest("REFUND_ARRANGEMENT_EXISTS",
                    "该申请已有退款安排，请完成声明与匹配后再发起");
        }
    }

    private String moneyText(ExpenseCurrentAccount account) {
        if (account == null || account.getBalance() == null) {
            return "（无余额）";
        }
        return account.getBalance().getAmount().toPlainString() + " " + account.getBalance().getCurrency();
    }

    // 步骤 5：借款人声明退款已办理；声明后待办结束、安排转入待匹配
    @PostMapping("/{applicationId}/declare")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.SETTLE_ADVANCE)
    @Transactional
    public Facts.RefundSettlementDetail declare(@PathVariable long applicationId, HttpServletRequest request) {
        Employee employee = subjects.requireEmployee();
        AdvanceApplication application = subjects.ownApplication(applicationId);
        FundArrangement refund = refundOf(application);
        if (refund == null) {
            throw ApiRejection.badRequest("REFUND_ARRANGEMENT_NOT_FOUND", "尚未发起退款结清，不能声明已办理");
        }
        if (!Boolean.TRUE.equals(refund.isPending())) {
            throw ApiRejection.badRequest("REFUND_ARRANGEMENT_DECLARED", "退款安排已声明或已匹配，不能重复声明");
        }
        Facts.RefundSettlement snapshot = facts.of(application, refund, null);
        guard.requireConfirmation(request, "declareRefund", "advanceSettlement", applicationId,
                "声明备用金退款已办理", List.of(
                        new ConfirmInChat.Item("备用金申请", "#" + applicationId),
                        new ConfirmInChat.Item("应退金额", snapshot.amount() + " " + snapshot.currency()),
                        new ConfirmInChat.Item("收款公司账号", textOf(snapshot.companyAccountNo())),
                        new ConfirmInChat.Item("声明后", "记录声明人与时间，退款待办结束，安排转入出纳核对到账")));
        settlementService.declareRefund(application, employee.getName(), new Date());
        FundArrangement refreshed = arrangementDAO.findRefundBySource(application.getId(), SOURCE);
        return new Facts.RefundSettlementDetail(java.time.Instant.now().toString(),
                facts.of(application, refreshed, null));
    }

    private FundArrangement refundOf(AdvanceApplication application) {
        FundArrangement refund = arrangementDAO.findRefundBySource(application.getId(), SOURCE);
        if (refund == null) {
            throw ApiRejection.notFound("REFUND_ARRANGEMENT_NOT_FOUND", "备用金退款安排不存在");
        }
        return refund;
    }

    private String textOf(String value) {
        return value == null || value.isBlank() ? "（未填）" : value;
    }
}
