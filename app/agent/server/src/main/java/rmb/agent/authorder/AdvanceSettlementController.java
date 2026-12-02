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
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.app.core.workflow.TaskCenter;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.integration.AdvanceSettlementService;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.organization.Employee;

/**
 * 员工侧的备用金退款待办（UC-01-03 步骤 4–5、REV-EXP-56）。
 *
 * 退款安排成立即为借款员工建立待办，与发起人无关；声明「已办理」经领域入口同时结束任务，
 * 安排转入出纳的待匹配。出纳侧的付款待办理仍走 {@code /api/agent/arrangements}，两条待办不混。
 */
@RestController
@RequestMapping("/api/agent/advance-settlements")
public class AdvanceSettlementController {

    private static final String SOURCE = ExpenseApplication.class.getName();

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
    private WriteGuard guard;

    // 本人名下在办的退款待办：任务表为准，已结束的任务不出现（REV-EXP-53）
    @GetMapping
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.SETTLE_ADVANCE)
    @Transactional(readOnly = true)
    public Facts.RefundSettlementList list() {
        subjects.requireEmployee();
        List<Facts.RefundSettlement> items = new ArrayList<>();
        for (TaskCenter.EntityTask<ExpenseApplication> task : taskCenter.myRefundSettlements()) {
            ExpenseApplication application = task.target();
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
        ExpenseApplication application = subjects.ownApplication(applicationId);
        return new Facts.RefundSettlementDetail(java.time.Instant.now().toString(),
                facts.of(application, refundOf(application), null));
    }

    // 步骤 5：借款人声明退款已办理；声明后待办结束、安排转入待匹配
    @PostMapping("/{applicationId}/declare")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.SETTLE_ADVANCE)
    @Transactional
    public Facts.RefundSettlementDetail declare(@PathVariable long applicationId, HttpServletRequest request) {
        Employee employee = subjects.requireEmployee();
        ExpenseApplication application = subjects.ownApplication(applicationId);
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

    private FundArrangement refundOf(ExpenseApplication application) {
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
