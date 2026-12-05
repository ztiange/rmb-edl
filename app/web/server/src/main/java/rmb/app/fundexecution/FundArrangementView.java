package rmb.app.fundexecution;

import java.math.BigDecimal;
import java.util.Date;

import org.springframework.stereotype.Component;

import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.fundexecution.FundSourceRef;

// 资金安排的视图投影：声明、匹配与任务详情共用一份字段口径。
@Component
public class FundArrangementView {

    public record ArrangementDto(Long id, Long sourceId, String sourceType, String sourceTypeLabel,
            String sourceDescription,
            String fundDirection, String fundDirectionLabel, String counterpartyAccount,
            BigDecimal amount, String currency, Date matchingDate, String declaredBy, Date declaredAt) {
    }

    public ArrangementDto toDto(FundArrangement arrangement) {
        FundSourceRef source = arrangement.getSource();
        return new ArrangementDto(
                arrangement.getId(),
                source == null ? null : source.getId(),
                source == null ? null : source.getSource(),
                FundSourceLabels.labelOf(source == null ? null : source.getSource()),
                source == null ? null : source.getDescription(),
                arrangement.getFundDirection() == null ? null : arrangement.getFundDirection().name(),
                FundDirectionLabels.labelOf(arrangement.getFundDirection()),
                arrangement.getCounterpartyAccount(),
                arrangement.getAmount() == null ? null : arrangement.getAmount().getAmount(),
                arrangement.getAmount() == null ? null : arrangement.getAmount().getCurrency(),
                arrangement.getMatchingDate(),
                arrangement.getDeclaredBy(),
                arrangement.getDeclaredAt());
    }
}
