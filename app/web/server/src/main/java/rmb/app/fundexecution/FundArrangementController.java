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

import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.common.ApiRejection;
import rmb.app.core.fund.FundMatchOrchestrator;
import rmb.domain.fundexecution.BankStatement;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundConfirmationService;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.organization.Employee;

// 资金安排（UC-01-01 步骤 7–9、UC-13-02 §7.1）：
// 待办理 → 出纳执行确认（登记「已办理」）→ 进入待匹配；匹配候选按对方账号与基准日期取已入库流水。
// 付款安排在确认时即登记放款/补付；流水核对只记录匹配，不改写流水与资金事实。
// 待办理与待匹配清单由统一任务查询给出，这里只保留单条安排的声明与候选流水。
@RestController
@RequestMapping("/api/fundexecution/arrangements")
public class FundArrangementController {

    public record CandidateStatementDto(Long id, String bankRef, Date occurredAt, BigDecimal amount,
            String currency, String fundDirection, String fundDirectionLabel, String counterpartyName,
            String rawContent) {
    }

    @Autowired
    private FundConfirmationService confirmationService;

    @Autowired
    private FundMatchOrchestrator orchestrator;

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private FundArrangementView view;

    // 步骤 8：网银办理后声明「已办理」，只登记声明人与时间；凭证信息以银行流水为准（声明人取当前员工流程身份）。
    // 退款安排（员工→企业）的办理声明归借款员工本人，经备用金结清页办理（UC-01-03 步骤 5）；出纳只负责匹配，不代声明。
    @PostMapping("/{id}/declare")
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional
    public FundArrangementView.ArrangementDto declare(@PathVariable long id) {
        Employee employee = currentEmployee();
        FundArrangement arrangement = requireArrangement(id);
        if (arrangement.getFundDirection() == FundDirection.refund) {
            throw ApiRejection.forbidden("REFUND_DECLARATION_BY_OWNER_ONLY",
                    "退款办理声明须由借款员工本人在备用金结清页办理，出纳不代声明");
        }
        orchestrator.declare(arrangement, employee.getName());
        return view.toDto(arrangement);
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
        return systemUserService.requireEmployee("当前账号未绑定员工流程身份，不能办理资金安排");
    }

    private FundArrangement requireArrangement(long id) {
        FundArrangement arrangement = objectFactory.get(FundArrangement.class, id);
        if (arrangement == null) {
            throw ApiRejection.notFound("ARRANGEMENT_NOT_FOUND", "资金安排不存在");
        }
        return arrangement;
    }

    private CandidateStatementDto toCandidateDto(BankStatement statement) {
        return new CandidateStatementDto(
                statement.getId(),
                statement.getBankRef(),
                statement.getOccurredAt(),
                statement.getAmount() == null ? null : statement.getAmount().getAmount(),
                statement.getAmount() == null ? null : statement.getAmount().getCurrency(),
                statement.getFundDirection() == null ? null : statement.getFundDirection().name(),
                FundDirectionLabels.labelOf(statement.getFundDirection()),
                statement.getCounterpartyName(),
                statement.getRawContent());
    }
}
