package rmb.domain.authorder.port;

// 员工主数据中的收款账户快照来源；账号与户名由外部系统共同提供。
public final class EmployeeReceivingAccount {

    private final String accountNo;
    private final String accountName;

    public EmployeeReceivingAccount(String accountNo, String accountName) {
        this.accountNo = accountNo;
        this.accountName = accountName;
    }

    public String getAccountNo() {
        return accountNo;
    }

    public String getAccountName() {
        return accountName;
    }
}
