package rmb.agent.channel;

import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.support.AdvanceApplicationStatus;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.domain.expenseaccount.ExpenseCurrentAccount;
import rmb.domain.expenseaccount.ExpenseCurrentAccountDAO;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.fundexecution.MatchGroup;
import rmb.domain.reimbursement.ReimbursementApproval;
import rmb.domain.reimbursement.ReimbursementOrderDAO;

/**
 * 可办动作的服务端计算（D4/D9）：能不能办 = 状态机 ∧ 权限 ∧ 职责。
 *
 * 权限与职责由调用方（端点注解、待办归属）先行保证，这里只按状态机给出候选与卡点原因。
 * 助手不应该自己从状态推断动作——那样每加一个状态就要改一次 skill，且必然漂移。
 */
@Component
public class Actions {

    private static final String APPLICATION_SOURCE = AdvanceApplication.class.getName();

    @Autowired
    private ExpenseCurrentAccountDAO accountDAO;

    @Autowired
    private FundArrangementDAO arrangementDAO;

    @Autowired
    private ReimbursementOrderDAO orderDAO;

    // 备用金申请：本人可办的动作随形式生命周期变化
    public Facts.Actions forApplication(AdvanceApplication application) {
        String status = statusOf(application);
        // 已放款且仍欠公司：本人可以发起结清退款（UC-01-03 步骤 1–3、REV-EXP-15）；
        // 余额与退款安排的判定同源，助手不自行推导。已发起过退款安排时不再给这个动作。
        if ("disbursed".equals(status) && refundable(application)) {
            return new Facts.Actions(List.of(
                    new Facts.Action("initiateRefund", "发起结清退款", true)), null);
        }
        return switch (status) {
            case "draft" -> new Facts.Actions(List.of(
                    new Facts.Action("update", "修改草稿", false),
                    new Facts.Action("submit", "提交审批", true),
                    new Facts.Action("abandon", "作废", false)), null);
            case "rejected" -> new Facts.Actions(List.of(
                    new Facts.Action("revise", "修订后重提", false),
                    new Facts.Action("abandon", "作废", false)), null);
            case "pending" -> Facts.Actions.none("等待审批结果，不能修改或撤回");
            case "awaitingFund" -> Facts.Actions.none("已生效，等待出纳办理放款");
            case "disbursed" -> Facts.Actions.none("已放款，当前有其他在办事项或结算安排");
            case "settled" -> Facts.Actions.none("已经济结清");
            default -> Facts.Actions.none("已作废，不可再操作");
        };
    }

    // 可发起退款结清 = 已开立往来账户且余额为正（员工欠公司）且尚未发起过退款安排。
    // 与「发起退款」端点、领域规则同一口径：余额与安排状态只读一次事实，不让助手心算。
    private boolean refundable(AdvanceApplication application) {
        ExpenseCurrentAccount account = accountDAO.findByApplication(application.getId(), APPLICATION_SOURCE);
        if (account == null || account.getBalance() == null || account.getBalance().getAmount().signum() <= 0) {
            return false;
        }
        return arrangementDAO.findRefundBySource(application.getId(), APPLICATION_SOURCE) == null;
    }

    // 已放款且仍有余额时，“继续报销”和“发起结清”是同一申请上的两个可选后续。
    public Facts.Actions forAdvanceBalance(AdvanceApplication application) {
        if (Boolean.TRUE.equals(application.isDisbursed()) && canTreatBalance(application)) {
            return advanceBalanceActions();
        }
        return Facts.Actions.none("当前没有待处理的备用金余额");
    }

    private Facts.Actions advanceBalanceActions() {
        return new Facts.Actions(List.of(
                new Facts.Action("createAdvanceFiling", "继续报销", false),
                new Facts.Action("initiateRefund", "发起结清退款", true)), null);
    }

    private boolean canTreatBalance(AdvanceApplication application) {
        return refundable(application)
                && orderDAO.activeOf(application.getId(), APPLICATION_SOURCE) == null;
    }

    // 审批：只有本人名下在办任务可办，且必须写意见
    public Facts.Actions forApproval(ExpenseApplicationApproval approval) {
        if (!"PENDING".equals(approval.getOutcome())) {
            return Facts.Actions.none("已出结论（" + approval.getOutcome() + "）");
        }
        return new Facts.Actions(List.of(
                new Facts.Action("approve", "批准", true),
                new Facts.Action("reject", "驳回", true)), null);
    }

    // 报销审批：备用金报销与直报共用同一流程；动作名与备用金申请审批区分开，避免助手拿错端点
    public Facts.Actions forFilingApproval(ReimbursementApproval approval) {
        if (!"PENDING".equals(approval.getOutcome())) {
            return Facts.Actions.none("已出结论（" + approval.getOutcome() + "）");
        }
        return new Facts.Actions(List.of(
                new Facts.Action("approveFiling", "批准报销", true),
                new Facts.Action("rejectFiling", "驳回报销", true)), null);
    }

    // 资金安排：声明归出纳（退款由借款员工本人办），匹配归资金执行
    public Facts.Actions forArrangement(FundArrangement arrangement) {
        if (Boolean.TRUE.equals(arrangement.isPending())) {
            if (arrangement.getFundDirection() == FundDirection.refund) {
                return Facts.Actions.none("退款由借款员工本人在结清页声明，出纳不代声明");
            }
            return new Facts.Actions(List.of(
                    new Facts.Action("declare", "声明已办理", true)), null);
        }
        if (Boolean.TRUE.equals(arrangement.isDeclared())) {
            return new Facts.Actions(List.of(
                    new Facts.Action("matchAuto", "自动匹配流水", true),
                    new Facts.Action("matchManual", "人工匹配流水", true)), null);
        }
        return Facts.Actions.none("已匹配；如需改配，先解除原匹配");
    }

    public Facts.Actions forMatch(MatchGroup matchedGroup) {
        if (Boolean.TRUE.equals(matchedGroup.isActive())) {
            return new Facts.Actions(List.of(
                    new Facts.Action("release", "解除匹配", true)), null);
        }
        return Facts.Actions.none("匹配已解除");
    }

    // 备用金退款待办：只有借款员工本人可声明已办理；已声明或已匹配时没有可办动作（REV-EXP-56）
    public Facts.Actions forRefundSettlement(FundArrangement refund) {
        if (refund != null && Boolean.TRUE.equals(refund.isPending())) {
            return new Facts.Actions(List.of(
                    new Facts.Action("declareRefund", "声明退款已办理", true)), null);
        }
        return Facts.Actions.none("退款安排已声明或已匹配");
    }

    // 消费明细：已在本单成行时先删行才能改；单据不可写由领域拒绝
    public Facts.Actions forEntry(boolean used) {
        if (used) {
            return Facts.Actions.none("已在本单成行，删行后才能修改或作废");
        }
        return new Facts.Actions(List.of(
                new Facts.Action("editEntry", "修改", false),
                new Facts.Action("voidEntry", "作废", true)), null);
    }

    // 票据：被拒才需要纠正重验；已准入的票面定格
    public Facts.Actions forInvoice(String status, boolean occupied) {
        if (occupied) {
            return Facts.Actions.none("已被报销单征召，不能改动");
        }
        return switch (status) {
            case "rejected" -> new Facts.Actions(List.of(
                    new Facts.Action("recheckInvoice", "纠正后重验", false)), null);
            case "admitted" -> Facts.Actions.none("已准入，票面定格");
            default -> Facts.Actions.none("待校验，无需操作");
        };
    }

    // 填报：草稿与驳回后都可维护凭证关系和明细、可提交、可作废；其余状态没有可办动作
    public Facts.Actions forFiling(String status, boolean advance) {
        String select = advance ? "selectAdvanceFilingEvidence" : "selectFilingEvidence";
        String pair = advance ? "pairAdvanceFilingEvidence" : "pairFilingEvidence";
        String unpair = advance ? "unpairAdvanceFilingEvidence" : "unpairFilingEvidence";
        String remove = advance ? "removeAdvanceFilingEvidence" : "removeFilingEvidence";
        String save = advance ? "saveAdvanceFiling" : "saveFiling";
        String submit = advance ? "submitAdvanceFiling" : "submitFiling";
        String abandon = advance ? "abandonAdvanceFiling" : "abandonFiling";
        return switch (status) {
            case "draft" -> new Facts.Actions(List.of(
                    new Facts.Action(select, "选入本单", false),
                    new Facts.Action(pair, "配对明细", false),
                    new Facts.Action(unpair, "解除配对", false),
                    new Facts.Action(remove, "移出本单", false),
                    new Facts.Action(save, "保存整单", false),
                    new Facts.Action(submit, "提交报销", true),
                    new Facts.Action(abandon, "作废", false)), null);
            case "rejected" -> new Facts.Actions(List.of(
                    new Facts.Action(select, "选入本单", false),
                    new Facts.Action(pair, "配对明细", false),
                    new Facts.Action(unpair, "解除配对", false),
                    new Facts.Action(remove, "移出本单", false),
                    new Facts.Action(save, "修订后重提", false),
                    new Facts.Action(submit, "提交报销", true),
                    new Facts.Action(abandon, "作废", false)), null);
            case "submitted" -> Facts.Actions.none("已提交，等待审批结果");
            case "effective" -> Facts.Actions.none("已认账，等待资金结算");
            case "settled" -> Facts.Actions.none("已结清");
            default -> Facts.Actions.none("已作废，不可再操作");
        };
    }

    private String statusOf(AdvanceApplication application) {
        return AdvanceApplicationStatus.of(application);
    }
}
