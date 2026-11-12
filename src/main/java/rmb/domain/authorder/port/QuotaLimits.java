package rmb.domain.authorder.port;

import java.math.BigDecimal;

// 额度规则三上限，按申请币种配置；多规则命中取最小值由提供方负责。
public final class QuotaLimits {

    private final BigDecimal singleLimit;
    private final int outstandingCountLimit;
    private final BigDecimal outstandingAmountLimit;

    public QuotaLimits(BigDecimal singleLimit, int outstandingCountLimit, BigDecimal outstandingAmountLimit) {
        this.singleLimit = singleLimit;
        this.outstandingCountLimit = outstandingCountLimit;
        this.outstandingAmountLimit = outstandingAmountLimit;
    }

    public BigDecimal getSingleLimit() {
        return singleLimit;
    }

    public int getOutstandingCountLimit() {
        return outstandingCountLimit;
    }

    public BigDecimal getOutstandingAmountLimit() {
        return outstandingAmountLimit;
    }
}