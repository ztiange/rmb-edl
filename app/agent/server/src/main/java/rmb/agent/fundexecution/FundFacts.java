package rmb.agent.fundexecution;

import java.util.ArrayList;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.agent.channel.Actions;
import rmb.agent.channel.Facts;
import rmb.domain.fundexecution.BankStatement;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundSourceRef;
import rmb.domain.fundexecution.MatchGroup;

/**
 * 资金安排与匹配组的事实投影（UC-01-01 步骤 7–8、UC-13-02）。
 *
 * 单独成组件而不是留在控制器里：统一待办要按同一形状列出安排，
 * 两处各写一份投影迟早给出不同字段。
 */
@Component
public class FundFacts {

    @Autowired
    private Actions actions;

    public Facts.Arrangement of(FundArrangement arrangement) {
        FundSourceRef source = arrangement.getSource();
        String status = Boolean.TRUE.equals(arrangement.isMatched()) ? "matched"
                : Boolean.TRUE.equals(arrangement.isDeclared()) ? "declared" : "pending";
        return new Facts.Arrangement(
                arrangement.getId(),
                source == null ? null : source.getId(),
                source == null ? null : source.getSource(),
                source == null ? null : source.getDescription(),
                arrangement.getFundDirection() == null ? null : arrangement.getFundDirection().name(),
                arrangement.getCounterpartyAccount(),
                arrangement.getAmount() == null ? null : arrangement.getAmount().getAmount().toPlainString(),
                arrangement.getAmount() == null ? null : arrangement.getAmount().getCurrency(),
                arrangement.getMatchingDate() == null ? null : arrangement.getMatchingDate().toInstant().toString(),
                status,
                arrangement.getDeclaredBy(),
                arrangement.getDeclaredAt() == null ? null : arrangement.getDeclaredAt().toInstant().toString(),
                actions.forArrangement(arrangement));
    }

    public Facts.Match of(MatchGroup matchedGroup) {
        List<Facts.Statement> statements = new ArrayList<>();
        for (BankStatement statement : matchedGroup.getStatements()) {
            statements.add(of(statement));
        }
        return new Facts.Match(
                matchedGroup.getId(),
                matchedGroup.getArrangement() == null ? null : matchedGroup.getArrangement().getId(),
                matchedGroup.getNetAmount() == null ? null : matchedGroup.getNetAmount().getAmount().toPlainString(),
                matchedGroup.getNetAmount() == null ? null : matchedGroup.getNetAmount().getCurrency(),
                statements,
                matchedGroup.getMatchedBy(),
                matchedGroup.getMatchedAt() == null ? null : matchedGroup.getMatchedAt().toInstant().toString(),
                actions.forMatch(matchedGroup));
    }

    public Facts.Statement of(BankStatement statement) {
        return new Facts.Statement(
                statement.getId(),
                statement.getBankRef(),
                statement.getCounterpartyAccount(),
                statement.getCounterpartyName(),
                statement.getAmount() == null ? null : statement.getAmount().getAmount().toPlainString(),
                statement.getAmount() == null ? null : statement.getAmount().getCurrency(),
                statement.getFundDirection() == null ? null : statement.getFundDirection().name(),
                statement.getOccurredAt() == null ? null : statement.getOccurredAt().toInstant().toString());
    }
}
