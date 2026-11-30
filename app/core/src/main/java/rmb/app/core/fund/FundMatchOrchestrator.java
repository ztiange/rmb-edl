package rmb.app.core.fund;

import java.util.ArrayList;
import java.util.Date;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.common.ApiRejection;
import rmb.domain.authorder.AdvanceApplicationForm;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.integration.ExpenseApplicationService;
import rmb.domain.authorder.integration.ExpenseAuthorizationTransactionService;
import rmb.domain.fundexecution.BankStatement;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundConfirmationService;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.fundexecution.FundMatchReleaseService;
import rmb.domain.fundexecution.FundSourceRef;
import rmb.domain.fundexecution.MatchGroup;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.ReimbursementOrderDAO;
import rmb.domain.reimbursement.integration.ReimbursementSettlementService;

/**
 * 资金确认的编排：匹配成立之后的「放款 / 退款 / 补付登记」必须与匹配在同一处完成。
 *
 * 这段顺序本身是业务规则（先按已放款识别退款与补付，再登记首次放款），页面与助手
 * 两个通道若各写一份，迟早会一边登记、一边漏登记。因此编排只留这一份。
 */
@Component
public class FundMatchOrchestrator {

    private static final String EXPENSE_APPLICATION_SOURCE = ExpenseApplication.class.getName();

    /** 直报补付安排以报销单为业务来源，与备用金放款/结算区分（UC-02-02 步骤 9–12、REV-EXP-37）。 */
    private static final String REIMBURSEMENT_SOURCE = ReimbursementOrder.class.getName();

    @Autowired
    private FundConfirmationService confirmationService;

    @Autowired
    private FundMatchReleaseService releaseService;

    @Autowired
    private FundAutoMatcher autoMatcher;

    @Autowired
    private ExpenseApplicationService applicationService;

    @Autowired
    private ExpenseAuthorizationTransactionService authorizationTransactionService;

    @Autowired
    private ReimbursementOrderDAO reimbursementOrderDAO;

    @Autowired
    private ReimbursementSettlementService reimbursementSettlementService;

    @Autowired
    private IObjectFactory objectFactory;

    // 候选流水（UC-13-02 步骤 2）：同一对方账号、同一基准日期且未被有效匹配占用
    public List<BankStatement> candidatesOf(FundArrangement arrangement) {
        List<BankStatement> candidates = new ArrayList<>();
        for (BankStatement statement : confirmationService.candidatesFor(arrangement)) {
            candidates.add(statement);
        }
        return candidates;
    }

    // 自动匹配（主流程步骤 1–4）：候选内无满足净额条件的组合时拒绝，不产生部分匹配
    public MatchGroup autoMatch(FundArrangement arrangement, String operatorName) {
        List<BankStatement> statements = autoMatcher.find(candidatesOf(arrangement), arrangement);
        if (statements.isEmpty()) {
            throw ApiRejection.badRequest("AUTO_MATCH_NOT_FOUND",
                    "没有可自动匹配的流水组合（净额需等于安排金额），请改由人工匹配");
        }
        return confirm(arrangement, statements, operatorName);
    }

    // 人工匹配（V1）：规则校验与自动匹配合一，未通过按 §4 保留待匹配
    public MatchGroup confirm(FundArrangement arrangement, List<BankStatement> statements, String operatorName) {
        if (statements == null || statements.isEmpty()) {
            throw ApiRejection.badRequest("STATEMENTS_REQUIRED", "请选择至少一笔流水");
        }
        MatchGroup matchedGroup = confirmationService.confirm(statements, List.of(arrangement), operatorName,
                new Date());
        // 先按「已放款」识别退款/补付，再登记首次放款：放款登记后形式已转已放款，顺序不能倒置
        registerAdvanceSettlement(arrangement);
        registerAdvanceDisbursement(arrangement);
        registerReimbursementSettlement(arrangement);
        return matchedGroup;
    }

    // 解除匹配（V7）：整组解除并恢复安排待匹配；权限与「匹配未被收付登记使用」由调用方与领域校验
    public MatchGroup release(MatchGroup matchedGroup, String accountId) {
        releaseService.release(matchedGroup, accountId, new Date());
        return matchedGroup;
    }

    // UC-01-03 步骤 6–7、V2：退款与备用金差额补付按「已办理＋已匹配」登记。
    // 首次放款的付款安排此时形式仍在待放款，不进入本分支。
    private void registerAdvanceSettlement(FundArrangement arrangement) {
        FundSourceRef source = arrangement.getSource();
        if (source == null || !EXPENSE_APPLICATION_SOURCE.equals(source.getSource()) || source.getId() == null) {
            return;
        }
        ExpenseApplication application = objectFactory.get(ExpenseApplication.class, source.getId());
        if (application == null) {
            return;
        }
        ApplicationProposal proposal = application.getEffectiveProposal();
        AdvanceApplicationForm form = proposal == null ? null : proposal.getAdvanceForm();
        if (form == null || !Boolean.TRUE.equals(form.isDisbursed())) {
            return;
        }
        String matchId = String.valueOf(arrangement.getMatchGroup().getId());
        if (arrangement.getFundDirection() == FundDirection.refund) {
            authorizationTransactionService.registerRefund(application, matchId, new Date(), arrangement.getAmount());
            return;
        }
        if (arrangement.getFundDirection() == FundDirection.payment) {
            ReimbursementOrder order = reimbursementOrderDAO.findEffectiveBySourceApplication(
                    application.getId(), EXPENSE_APPLICATION_SOURCE);
            if (order == null) {
                throw ApiRejection.badRequest("REIMBURSEMENT_ORDER_NOT_FOUND",
                        "未找到待结清的报销单，不能登记备用金补付结清");
            }
            reimbursementSettlementService.registerAdjustmentSettled(order, arrangement, new Date());
        }
    }

    // 步骤 10：备用金首次放款按「已办理＋已匹配」登记；退款与差额补付的登记归各自用例
    private void registerAdvanceDisbursement(FundArrangement arrangement) {
        FundSourceRef source = arrangement.getSource();
        if (source == null || !EXPENSE_APPLICATION_SOURCE.equals(source.getSource()) || source.getId() == null) {
            return;
        }
        ExpenseApplication application = objectFactory.get(ExpenseApplication.class, source.getId());
        if (application == null) {
            return;
        }
        ApplicationProposal proposal = application.getEffectiveProposal();
        AdvanceApplicationForm form = proposal == null ? null : proposal.getAdvanceForm();
        if (form == null || !Boolean.TRUE.equals(form.isAwaitingFund())) {
            return;
        }
        applicationService.registerDisbursement(application, new Date());
    }

    // 步骤 12：直报补付按「已办理＋已匹配」登记补付事实并使本张报销结清
    private void registerReimbursementSettlement(FundArrangement arrangement) {
        FundSourceRef source = arrangement.getSource();
        if (source == null || !REIMBURSEMENT_SOURCE.equals(source.getSource()) || source.getId() == null) {
            return;
        }
        ReimbursementOrder order = objectFactory.get(ReimbursementOrder.class, source.getId());
        if (order == null || !Boolean.TRUE.equals(order.isEffective())) {
            return;
        }
        reimbursementSettlementService.registerAdjustmentSettled(order, arrangement, new Date());
    }
}
