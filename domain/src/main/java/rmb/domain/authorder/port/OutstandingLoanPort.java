package rmb.domain.authorder.port;

// 未核销借款端口：本人当前未结清借款的笔数与金额，权威在费用账户模块。
// 受理把「未核销含本笔」校验放进核心实体，跨边界经此契约取得用量，不直接依赖费用账户 DAO。
public interface OutstandingLoanPort {

    OutstandingUsage outstandingUsageOf(Long applicantId, String source, String currency);
}