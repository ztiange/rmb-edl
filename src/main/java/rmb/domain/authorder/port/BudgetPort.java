package rmb.domain.authorder.port;

import java.math.BigDecimal;

// 预算系统端口：预算余额与占用台账的权威在外部，本模块只发起占用与释放。
public interface BudgetPort {

    // 占用成功返回外部占用凭证号（释放时凭它定位）；可用预算不足时抛异常，调用方事务整体回滚。
    String occupy(String costCenter, String currency, BigDecimal amount, String requestKey);

    void release(String occupancyRef);

    // 认账即消耗（UC2-T8）：报销认账生效时按费用归属计入消耗。
    // 借款模式为冻结转消耗、直报为直接消耗；外部冻结消耗接口待确认，本期桩只登记消耗事实。
    void consume(String costCenter, String currency, BigDecimal amount, String requestKey);
}