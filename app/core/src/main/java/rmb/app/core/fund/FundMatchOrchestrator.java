package rmb.app.core.fund;

import java.util.ArrayList;
import java.util.Date;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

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
import rmb.domain.reimbursement.integration.ReimbursementService;
import rmb.domain.reimbursement.integration.ReimbursementSettlementService;

/**
 * 资金执行的编排：执行确认与流水核对之后的业务登记只保留这一份。
 *
 * 付款安排（放款、补付）在登记「已办理」后立即成立；退款安排只在匹配成立（到账确认）后登记。
 * 页面与助手两个通道若各写一份，迟早会一边登记、一边漏登记，因此编排只留这一份。
 */
@Component
public class FundMatchOrchestrator {

    private static final String EXPENSE_APPLICATION_SOURCE = ExpenseApplication.class.getName();

    /** 直报补付安排以报销单为业务来源，与备用金放款/结算区分（UC-02-02 步骤 9–11、REV-EXP-37）。 */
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
    private ReimbursementService reimbursementService;

    @Autowired
    private IObjectFactory objectFactory;

    private static final Logger log = LoggerFactory.getLogger(FundMatchOrchestrator.class);

    // 候选流水（UC-13-02 步骤 2）：同一对方账号、同一基准日期且未被有效匹配占用
    public List<BankStatement> candidatesOf(FundArrangement arrangement) {
        List<BankStatement> candidates = new ArrayList<>();
        for (BankStatement statement : confirmationService.candidatesFor(arrangement)) {
            candidates.add(statement);
        }
        return candidates;
    }

    // 执行确认（UC-01-01 步骤 8–9、UC-01-03 V2、UC-02-02 步骤 10–11）：
    // 付款安排在登记「已办理」后立即成立放款或补付；退款安排只登记声明，等匹配（到账确认）后登记退款。
    public void declare(FundArrangement arrangement, String operatorName) {
        Date declaredAt = new Date();
        arrangement.declare(operatorName, declaredAt);
        if (arrangement.getFundDirection() == FundDirection.payment) {
            registerPayment(arrangement, declaredAt);
        }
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
        // 付款安排已在执行确认时成立；只有退款安排要等匹配成到账确认后登记退款（REV-EXP-54）
        if (arrangement.getFundDirection() == FundDirection.refund) {
            registerRefund(arrangement);
        }
        return matchedGroup;
    }

    // 解除匹配（V7）：整组解除并恢复安排待匹配；退款匹配的登记边界与付款匹配的关账冻结由调用方与领域校验
    public MatchGroup release(MatchGroup matchedGroup, String accountId) {
        releaseService.release(matchedGroup, accountId, new Date());
        return matchedGroup;
    }

    // UC-01-01 步骤 9、UC-01-03 V2、UC-02-02 步骤 11：执行确认后登记付款事实。
    // 首次放款转为已放款并成立借款；差额补付冲减公司欠款并结清报销单。
    private void registerPayment(FundArrangement arrangement, Date registeredAt) {
        FundSourceRef source = arrangement.getSource();
        if (source == null || source.getId() == null) {
            return;
        }
        if (EXPENSE_APPLICATION_SOURCE.equals(source.getSource())) {
            ExpenseApplication application = objectFactory.get(ExpenseApplication.class, source.getId());
            if (application == null) {
                return;
            }
            ApplicationProposal proposal = application.getEffectiveProposal();
            AdvanceApplicationForm form = proposal == null ? null : proposal.getAdvanceForm();
            if (form == null) {
                return;
            }
            if (Boolean.TRUE.equals(form.isAwaitingFund())) {
                applicationService.registerDisbursement(application, registeredAt);
                prebuildReimbursementDraft(application);
                return;
            }
            if (Boolean.TRUE.equals(form.isDisbursed())) {
                ReimbursementOrder order = reimbursementOrderDAO.findEffectiveBySourceApplication(
                        application.getId(), EXPENSE_APPLICATION_SOURCE);
                if (order == null) {
                    throw ApiRejection.badRequest("REIMBURSEMENT_ORDER_NOT_FOUND",
                            "未找到待结清的报销单，不能登记备用金补付结清");
                }
                reimbursementSettlementService.registerAdjustmentSettled(order, arrangement, registeredAt);
            }
            return;
        }
        if (REIMBURSEMENT_SOURCE.equals(source.getSource())) {
            ReimbursementOrder order = objectFactory.get(ReimbursementOrder.class, source.getId());
            if (order == null || !Boolean.TRUE.equals(order.isEffective())) {
                return;
            }
            reimbursementSettlementService.registerAdjustmentSettled(order, arrangement, registeredAt);
        }
    }

    // UC-01-01 步骤 10（REV-EXP-55）：放款成立后由系统预建首张空白报销草稿。
    // 放款是已发生的收付事实，预建失败不得回滚放款；员工进入填报入口时由 ensureOrder 幂等补建。
    private void prebuildReimbursementDraft(ExpenseApplication application) {
        try {
            reimbursementService.prebuildAfterDisbursement(application);
        } catch (RuntimeException e) {
            log.warn("放款已登记，预建报销草稿失败（申请 {}）：进入填报入口时将补建", application.getId(), e);
        }
    }

    // UC-01-03 步骤 6–7：员工退款属公司收款，匹配成立（到账确认）后才登记退款并冲减欠款。
    private void registerRefund(FundArrangement arrangement) {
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
        MatchGroup matchedGroup = arrangement.getMatchGroup();
        authorizationTransactionService.registerRefund(application, String.valueOf(matchedGroup.getId()),
                matchedGroup.getMatchedAt(), arrangement.getAmount());
    }
}
