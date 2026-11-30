package rmb.app.core.fund;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import org.springframework.stereotype.Component;

import rmb.domain.fundexecution.BankStatement;
import rmb.domain.fundexecution.FundArrangement;

// 自动匹配的搜索策略（UC-13-02 §5、§7.2）：在候选流水中找出净额等于安排金额的组合。
// 候选筛选与净额校验仍归领域确认服务；这里只回答「自动匹配选哪些流水」。
// 两个通道共用：策略只有一份，避免页面与助手选出不同的流水组合。
@Component
public class FundAutoMatcher {

    // 同日同对方账号的候选通常很少；上限只用于兜底，避免组合搜索失控
    private static final int MAX_STATEMENTS = 20;
    private static final int MAX_VISITED = 200_000;

    // 无满足净额条件的组合时返回空列表，调用方转人工匹配（V1）
    public List<BankStatement> find(List<BankStatement> candidates, FundArrangement arrangement) {
        List<BankStatement> pool = new ArrayList<>(candidates);
        pool.sort(Comparator.comparing(BankStatement::getOccurredAt).thenComparing(BankStatement::getId));
        if (pool.size() > MAX_STATEMENTS) {
            pool = pool.subList(0, MAX_STATEMENTS);
        }
        long target = cents(arrangement.getAmount().getAmount());
        long[] deltas = new long[pool.size()];
        for (int i = 0; i < pool.size(); i++) {
            BankStatement statement = pool.get(i);
            long amount = cents(statement.getAmount().getAmount());
            deltas[i] = statement.getFundDirection() == arrangement.getFundDirection() ? amount : -amount;
        }
        List<Integer> chosen = new ArrayList<>();
        if (!search(deltas, 0, target, chosen, new HashSet<>(), new int[] { 0 })) {
            return List.of();
        }
        List<BankStatement> result = new ArrayList<>();
        for (int index : chosen) {
            result.add(pool.get(index));
        }
        return result;
    }

    private boolean search(long[] deltas, int index, long remaining, List<Integer> chosen, Set<String> failed,
            int[] visited) {
        if (remaining == 0 && !chosen.isEmpty()) {
            return true;
        }
        if (index >= deltas.length || visited[0] >= MAX_VISITED) {
            return false;
        }
        visited[0]++;
        String key = index + ":" + remaining;
        if (failed.contains(key)) {
            return false;
        }
        // 先尝试选中当前流水：单笔精确命中时最快成立
        chosen.add(index);
        if (search(deltas, index + 1, remaining - deltas[index], chosen, failed, visited)) {
            return true;
        }
        chosen.remove(chosen.size() - 1);
        if (search(deltas, index + 1, remaining, chosen, failed, visited)) {
            return true;
        }
        failed.add(key);
        return false;
    }

    private long cents(BigDecimal amount) {
        return amount.movePointRight(2).setScale(0, RoundingMode.HALF_UP).longValueExact();
    }
}
