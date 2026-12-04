package rmb.app.fundexecution;

import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.reimbursement.ReimbursementOrder;

// 资金安排的业务来源类型标签：备用金放款/结算以费用申请为来源，直报补付以报销单为来源。
// 资金办理与匹配列表共用，让出纳在事由文本之外先按业务类型区分来源。
public final class FundSourceLabels {

    private FundSourceLabels() {
    }

    public static String labelOf(String source) {
        if (source == null) {
            return null;
        }
        if (AdvanceApplication.class.getName().equals(source)) {
            return "备用金";
        }
        if (ReimbursementOrder.class.getName().equals(source)) {
            return "报销单";
        }
        return null;
    }
}
