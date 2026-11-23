package rmb.app.fundexecution;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.langlab.domain.security.User;
import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.auth.SessionSystemUserService;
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
import rmb.domain.fundexecution.MatchGroupDAO;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeUser;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.ReimbursementOrderDAO;
import rmb.domain.reimbursement.integration.ReimbursementSettlementService;

// 执行确认（步骤 7，UC-13-02 主流程、V1、V5、V7）：
// 自动匹配优先，不能成立时转人工；规则校验与匹配组落库归领域确认服务。
// 匹配成立后系统按「已办理＋已匹配」登记备用金放款（UC-01-01 步骤 10）；
// 解除匹配以权限与「匹配未被收付登记使用」双重校验（§7.3）。
@RestController
@RequestMapping("/api/fundexecution/matches")
public class FundConfirmationController {

    public record AutoMatchRequest(Long arrangementId) {
    }

    public record ManualMatchRequest(Long arrangementId, List<Long> statementIds) {
    }

    public record MatchedStatementDto(Long id, String bankRef, Date occurredAt, BigDecimal amount, String currency,
            String fundDirection, String fundDirectionLabel) {
    }

    public record MatchDto(Long id, Long arrangementId, String sourceTypeLabel, String sourceDescription,
            String fundDirection,
            String fundDirectionLabel, String counterpartyAccount, BigDecimal arrangementAmount, String currency,
            BigDecimal netAmount, List<MatchedStatementDto> statements, String matchedBy, Date matchedAt) {
    }

    private static final String EXPENSE_APPLICATION_SOURCE = ExpenseApplication.class.getName();

    // 直报补付安排以报销单为业务来源，与备用金放款/结算区分（UC-02-02 步骤 9–12、REV-EXP-37）
    private static final String REIMBURSEMENT_SOURCE = ReimbursementOrder.class.getName();

    @Autowired
    private FundConfirmationService confirmationService;

    @Autowired
    private FundMatchReleaseService releaseService;

    @Autowired
    private MatchGroupDAO matchGroupDAO;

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
    private SessionSystemUserService systemUserService;

    @Autowired
    private IObjectFactory objectFactory;

    // 自动匹配（主流程步骤 1–4）：候选内无满足净额条件的组合时拒绝，不产生部分匹配
    @PostMapping("/auto")
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional
    public MatchDto auto(@RequestBody AutoMatchRequest req) {
        Employee employee = currentEmployee();
        FundArrangement arrangement = requireDeclared(req == null ? null : req.arrangementId());
        List<BankStatement> statements = autoMatcher.find(
                confirmationService.candidatesFor(arrangement), arrangement);
        if (statements.isEmpty()) {
            throw ApiRejection.badRequest("AUTO_MATCH_NOT_FOUND",
                    "没有可自动匹配的流水组合（净额需等于安排金额），请改由人工匹配");
        }
        return confirm(arrangement, statements, employee);
    }

    // 人工匹配（V1）：出纳选定流水，规则校验与自动匹配合一，未通过按 §4 保留待匹配
    @PostMapping("/manual")
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional
    public MatchDto manual(@RequestBody ManualMatchRequest req) {
        Employee employee = currentEmployee();
        FundArrangement arrangement = requireDeclared(req == null ? null : req.arrangementId());
        if (req.statementIds() == null || req.statementIds().isEmpty()) {
            throw ApiRejection.badRequest("STATEMENTS_REQUIRED", "请选择至少一笔流水");
        }
        List<BankStatement> statements = new ArrayList<>();
        for (Long statementId : req.statementIds()) {
            BankStatement statement = statementId == null ? null
                    : objectFactory.get(BankStatement.class, statementId);
            if (statement == null) {
                throw ApiRejection.badRequest("STATEMENT_NOT_FOUND", "所选流水不存在，请刷新后重试");
            }
            statements.add(statement);
        }
        return confirm(arrangement, statements, employee);
    }

    // 有效匹配组列表（解除入口）：已被收付登记使用的匹配仍列出，由解除时拒绝
    @GetMapping("/active")
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional(readOnly = true)
    public Map<String, Object> active() {
        List<MatchDto> items = new ArrayList<>();
        for (MatchGroup matchedGroup : matchGroupDAO.activeMatches()) {
            items.add(toDto(matchedGroup));
        }
        return Map.of("items", items, "total", items.size());
    }

    // 解除匹配（V7）：整组解除并恢复安排待匹配；权限判定取会话账号标识
    @PostMapping("/{id}/release")
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.RELEASE_MATCH)
    @Transactional
    public MatchDto release(@PathVariable long id) {
        MatchGroup matchedGroup = objectFactory.get(MatchGroup.class, id);
        if (matchedGroup == null || !Boolean.TRUE.equals(matchedGroup.isActive())) {
            throw ApiRejection.notFound("MATCH_NOT_FOUND", "匹配组不存在或已解除");
        }
        releaseService.release(matchedGroup, systemUserService.currentAccountId(), new Date());
        return toDto(matchedGroup);
    }

    private MatchDto confirm(FundArrangement arrangement, List<BankStatement> statements, Employee employee) {
        MatchGroup matchedGroup = confirmationService.confirm(statements, List.of(arrangement),
                employee.getName(), new Date());
        // 先按「已放款」识别退款/补付，再登记首次放款：放款登记后形式已转已放款，顺序不能倒置
        registerAdvanceSettlement(arrangement);
        registerAdvanceDisbursement(arrangement);
        registerReimbursementSettlement(arrangement);
        return toDto(matchedGroup);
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

    // 步骤 12：直报补付按「已办理＋已匹配」登记补付事实并使本张报销结清；
    // 未认账或非本品来源时不做处理（V8 等待由领域校验保证）。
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

    private FundArrangement requireDeclared(Long arrangementId) {
        if (arrangementId == null) {
            throw ApiRejection.badRequest("ARRANGEMENT_REQUIRED", "请选择要匹配的资金安排");
        }
        FundArrangement arrangement = objectFactory.get(FundArrangement.class, arrangementId);
        if (arrangement == null) {
            throw ApiRejection.notFound("ARRANGEMENT_NOT_FOUND", "资金安排不存在");
        }
        if (!Boolean.TRUE.equals(arrangement.isDeclared())) {
            throw ApiRejection.badRequest("ARRANGEMENT_NOT_DECLARED", "安排尚未声明已办理，不能发起匹配");
        }
        return arrangement;
    }

    private Employee currentEmployee() {
        User user = systemUserService.getCurrentUser();
        if (!(user instanceof EmployeeUser employeeUser) || employeeUser.getEmployee() == null) {
            throw ApiRejection.forbidden("EMPLOYEE_IDENTITY_REQUIRED",
                    "当前账号未绑定员工流程身份，不能办理执行确认");
        }
        return employeeUser.getEmployee();
    }

    private MatchDto toDto(MatchGroup matchedGroup) {
        FundArrangement arrangement = matchedGroup.getArrangement();
        FundSourceRef source = arrangement == null ? null : arrangement.getSource();
        List<MatchedStatementDto> statements = new ArrayList<>();
        for (BankStatement statement : matchedGroup.getStatements()) {
            statements.add(new MatchedStatementDto(
                    statement.getId(),
                    statement.getBankRef(),
                    statement.getOccurredAt(),
                    statement.getAmount() == null ? null : statement.getAmount().getAmount(),
                    statement.getAmount() == null ? null : statement.getAmount().getCurrency(),
                    statement.getFundDirection() == null ? null : statement.getFundDirection().name(),
                    directionLabelOf(statement.getFundDirection())));
        }
        return new MatchDto(
                matchedGroup.getId(),
                arrangement == null ? null : arrangement.getId(),
                FundSourceLabels.labelOf(source == null ? null : source.getSource()),
                source == null ? null : source.getDescription(),
                arrangement == null || arrangement.getFundDirection() == null ? null
                        : arrangement.getFundDirection().name(),
                arrangement == null ? null : directionLabelOf(arrangement.getFundDirection()),
                arrangement == null ? null : arrangement.getCounterpartyAccount(),
                arrangement == null || arrangement.getAmount() == null ? null : arrangement.getAmount().getAmount(),
                arrangement == null || arrangement.getAmount() == null ? null : arrangement.getAmount().getCurrency(),
                matchedGroup.getNetAmount() == null ? null : matchedGroup.getNetAmount().getAmount(),
                statements,
                matchedGroup.getMatchedBy(),
                matchedGroup.getMatchedAt());
    }

    private String directionLabelOf(FundDirection direction) {
        return FundDirectionLabels.labelOf(direction);
    }
}
