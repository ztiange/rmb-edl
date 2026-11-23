package rmb.app.fundexecution;

import rmb.domain.fundexecution.FundDirection;

// 资金收付方向的统一展示口径：以银行流水为准，对方户名另列展示，故方向标签用「对方」而非「员工」。
// 导入预览、资金安排与匹配候选共用，避免同一笔流水在不同页面出现不同方向文案。
public final class FundDirectionLabels {

    private FundDirectionLabels() {
    }

    public static String labelOf(FundDirection direction) {
        if (direction == null) {
            return null;
        }
        return switch (direction) {
            case payment -> "付款（企业→对方）";
            case refund -> "收款（对方→企业）";
        };
    }
}