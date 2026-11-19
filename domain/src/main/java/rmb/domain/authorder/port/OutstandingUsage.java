package rmb.domain.authorder.port;

import java.math.BigDecimal;

// 未核销借款用量：笔数与金额合计，按申请人身份与币种统计。
public final class OutstandingUsage {

    private final int outstandingCount;
    private final BigDecimal amount;

    public OutstandingUsage(int outstandingCount, BigDecimal amount) {
        this.outstandingCount = outstandingCount;
        this.amount = amount;
    }

    public int getOutstandingCount() {
        return outstandingCount;
    }

    public BigDecimal getAmount() {
        return amount;
    }
}