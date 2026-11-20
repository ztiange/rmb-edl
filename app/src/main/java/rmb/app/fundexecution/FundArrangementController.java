package rmb.app.fundexecution;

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
import rmb.app.auth.RequiresPermission;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.fundexecution.FundSourceRef;

// 待办理资金安排（步骤 5，UC-01-01 步骤 7；UC-13-02 列表）：备用金申请生效后自动形成的放款安排，
// 出纳承接办理。本步骤只呈现待办理事实；办理声明与放款登记归后续步骤。
@RestController
@RequestMapping("/api/fundexecution/arrangements")
public class FundArrangementController {

    public record PendingArrangementDto(Long id, Long sourceId, String sourceType, String sourceDescription,
            String fundDirection, String fundDirectionLabel, String counterpartyAccount,
            BigDecimal amount, String currency, Date matchingDate) {
    }

    @Autowired
    private FundArrangementDAO arrangementDAO;

    @GetMapping("/pending")
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional(readOnly = true)
    public Map<String, Object> pending() {
        List<PendingArrangementDto> items = new ArrayList<>();
        for (FundArrangement arrangement : arrangementDAO.pendingArrangements()) {
            items.add(toDto(arrangement));
        }
        return Map.of("items", items, "total", items.size());
    }

    private PendingArrangementDto toDto(FundArrangement arrangement) {
        FundSourceRef source = arrangement.getSource();
        return new PendingArrangementDto(
                arrangement.getId(),
                source == null ? null : source.getId(),
                source == null ? null : source.getSource(),
                source == null ? null : source.getDescription(),
                arrangement.getFundDirection() == null ? null : arrangement.getFundDirection().name(),
                directionLabelOf(arrangement.getFundDirection()),
                arrangement.getCounterpartyAccount(),
                arrangement.getAmount() == null ? null : arrangement.getAmount().getAmount(),
                arrangement.getAmount() == null ? null : arrangement.getAmount().getCurrency(),
                arrangement.getMatchingDate());
    }

    private String directionLabelOf(FundDirection direction) {
        if (direction == null) {
            return null;
        }
        return switch (direction) {
            case payment -> "付款（企业→员工）";
            case refund -> "退款（员工→企业）";
        };
    }
}
