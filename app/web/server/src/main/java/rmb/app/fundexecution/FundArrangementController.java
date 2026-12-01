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
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.langlab.domain.security.User;
import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.common.ApiRejection;
import rmb.app.core.fund.FundMatchOrchestrator;
import rmb.domain.fundexecution.BankStatement;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.fundexecution.FundConfirmationService;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.fundexecution.FundSourceRef;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeUser;

// 资金安排（UC-01-01 步骤 7–9、UC-13-02 §7.1）：
// 待办理 → 出纳执行确认（登记「已办理」）→ 进入待匹配列表；匹配候选按对方账号与基准日期取已入库流水。
// 付款安排在确认时即登记放款/补付；流水核对只记录匹配，不改写流水与资金事实。
@RestController
@RequestMapping("/api/fundexecution/arrangements")
public class FundArrangementController {

    public record PendingArrangementDto(Long id, Long sourceId, String sourceType, String sourceTypeLabel,
            String sourceDescription,
            String fundDirection, String fundDirectionLabel, String counterpartyAccount,
            BigDecimal amount, String currency, Date matchingDate) {
    }

    public record PendingMatchArrangementDto(Long id, Long sourceId, String sourceType, String sourceTypeLabel,
            String sourceDescription,
            String fundDirection, String fundDirectionLabel, String counterpartyAccount,
            BigDecimal amount, String currency, Date matchingDate, String declaredBy, Date declaredAt) {
    }

    public record CandidateStatementDto(Long id, String bankRef, Date occurredAt, BigDecimal amount,
            String currency, String fundDirection, String fundDirectionLabel, String counterpartyName,
            String rawContent) {
    }

    @Autowired
    private FundArrangementDAO arrangementDAO;

    @Autowired
    private rmb.app.core.workflow.TaskCenter taskCenter;

    @Autowired
    private FundConfirmationService confirmationService;

    @Autowired
    private FundMatchOrchestrator orchestrator;

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private IObjectFactory objectFactory;

    // 待办理清单只列出纳可声明的付款安排（放款 / 补付）；退款安排的办理声明归借款员工本人，
    // 经备用金结清页办理后才进入待匹配（UC-01-03 步骤 5），不出现在出纳待办理列表。
    @GetMapping("/pending")
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional(readOnly = true)
    public Map<String, Object> pending() {
        List<PendingArrangementDto> items = new ArrayList<>();
        for (rmb.app.core.workflow.TaskCenter.EntityTask<FundArrangement> task : taskCenter.myPendingArrangements()) {
            FundArrangement arrangement = task.target();
            if (arrangement.getFundDirection() != FundDirection.payment) {
                continue;
            }
            items.add(toPendingDto(arrangement));
        }
        return Map.of("items", items, "total", items.size());
    }

    // 待匹配列表：已声明「已办理」且尚未匹配的安排（UC-13-02 §7.1 进入条件）
    @GetMapping("/pending-match")
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional(readOnly = true)
    public Map<String, Object> pendingMatch() {
        List<PendingMatchArrangementDto> items = new ArrayList<>();
        for (rmb.app.core.workflow.TaskCenter.EntityTask<FundArrangement> task : taskCenter.myMatchingArrangements()) {
            items.add(toPendingMatchDto(task.target()));
        }
        return Map.of("items", items, "total", items.size());
    }

    // 步骤 8：网银办理后声明「已办理」，只登记声明人与时间；凭证信息以银行流水为准（声明人取当前员工流程身份）。
    // 退款安排（员工→企业）的办理声明归借款员工本人，经备用金结清页办理（UC-01-03 步骤 5）；出纳只负责匹配，不代声明。
    @PostMapping("/{id}/declare")
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional
    public PendingMatchArrangementDto declare(@PathVariable long id) {
        Employee employee = currentEmployee();
        FundArrangement arrangement = requireArrangement(id);
        if (arrangement.getFundDirection() == FundDirection.refund) {
            throw ApiRejection.forbidden("REFUND_DECLARATION_BY_OWNER_ONLY",
                    "退款办理声明须由借款员工本人在备用金结清页办理，出纳不代声明");
        }
        orchestrator.declare(arrangement, employee.getName());
        return toPendingMatchDto(arrangement);
    }

    // 候选流水（UC-13-02 步骤 2）：同一对方账号、同一基准日期且未被有效匹配占用的已入库流水，方向不预筛
    @GetMapping("/{id}/candidates")
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional(readOnly = true)
    public Map<String, Object> candidates(@PathVariable long id) {
        FundArrangement arrangement = requireArrangement(id);
        if (!Boolean.TRUE.equals(arrangement.isDeclared())) {
            throw ApiRejection.badRequest("ARRANGEMENT_NOT_DECLARED", "安排尚未声明已办理，不能发起匹配");
        }
        List<CandidateStatementDto> items = new ArrayList<>();
        for (BankStatement statement : confirmationService.candidatesFor(arrangement)) {
            items.add(toCandidateDto(statement));
        }
        return Map.of("items", items, "total", items.size());
    }

    private Employee currentEmployee() {
        User user = systemUserService.getCurrentUser();
        if (!(user instanceof EmployeeUser employeeUser) || employeeUser.getEmployee() == null) {
            throw ApiRejection.forbidden("EMPLOYEE_IDENTITY_REQUIRED",
                    "当前账号未绑定员工流程身份，不能办理资金安排");
        }
        return employeeUser.getEmployee();
    }

    private FundArrangement requireArrangement(long id) {
        FundArrangement arrangement = objectFactory.get(FundArrangement.class, id);
        if (arrangement == null) {
            throw ApiRejection.notFound("ARRANGEMENT_NOT_FOUND", "资金安排不存在");
        }
        return arrangement;
    }

    private PendingArrangementDto toPendingDto(FundArrangement arrangement) {
        FundSourceRef source = arrangement.getSource();
        return new PendingArrangementDto(
                arrangement.getId(),
                source == null ? null : source.getId(),
                source == null ? null : source.getSource(),
                FundSourceLabels.labelOf(source == null ? null : source.getSource()),
                source == null ? null : source.getDescription(),
                arrangement.getFundDirection() == null ? null : arrangement.getFundDirection().name(),
                directionLabelOf(arrangement.getFundDirection()),
                arrangement.getCounterpartyAccount(),
                arrangement.getAmount() == null ? null : arrangement.getAmount().getAmount(),
                arrangement.getAmount() == null ? null : arrangement.getAmount().getCurrency(),
                arrangement.getMatchingDate());
    }

    private PendingMatchArrangementDto toPendingMatchDto(FundArrangement arrangement) {
        FundSourceRef source = arrangement.getSource();
        return new PendingMatchArrangementDto(
                arrangement.getId(),
                source == null ? null : source.getId(),
                source == null ? null : source.getSource(),
                FundSourceLabels.labelOf(source == null ? null : source.getSource()),
                source == null ? null : source.getDescription(),
                arrangement.getFundDirection() == null ? null : arrangement.getFundDirection().name(),
                directionLabelOf(arrangement.getFundDirection()),
                arrangement.getCounterpartyAccount(),
                arrangement.getAmount() == null ? null : arrangement.getAmount().getAmount(),
                arrangement.getAmount() == null ? null : arrangement.getAmount().getCurrency(),
                arrangement.getMatchingDate(),
                arrangement.getDeclaredBy(),
                arrangement.getDeclaredAt());
    }

    private CandidateStatementDto toCandidateDto(BankStatement statement) {
        return new CandidateStatementDto(
                statement.getId(),
                statement.getBankRef(),
                statement.getOccurredAt(),
                statement.getAmount() == null ? null : statement.getAmount().getAmount(),
                statement.getAmount() == null ? null : statement.getAmount().getCurrency(),
                statement.getFundDirection() == null ? null : statement.getFundDirection().name(),
                directionLabelOf(statement.getFundDirection()),
                statement.getCounterpartyName(),
                statement.getRawContent());
    }

    private String directionLabelOf(FundDirection direction) {
        return FundDirectionLabels.labelOf(direction);
    }
}
