package rmb.domain.authorder.port;

// 费控政策端口：额度规则由独立模块或外部系统提供，本模块只消费规则、不持久化配置。
// 未核销笔数与金额是费用账户模块的事实，经 OutstandingLoanPort 跨边界取得。
public interface QuotaPolicyPort {

    QuotaLimits limitsOf(String employeeId, String currency);
}