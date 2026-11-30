package rmb.app.support;

import rmb.domain.authorder.AdvanceApplicationForm;
import rmb.domain.authorder.ExpenseApplication;

// 备用金形式状态码：页面列表与助手读侧共用同一份判定。
// 状态是模型事实（形式生命周期），不是某个入口的投影细节；
// 两处各写一遍会在新增状态时给出不同答案，因此单独收在这里。
public final class AdvanceApplicationStatus {

    private AdvanceApplicationStatus() {
    }

    // 状态码取备用金形式生命周期；申请已作废时以作废终态优先（形式已不可再操作）
    public static String of(ExpenseApplication application, AdvanceApplicationForm form) {
        if (application.getAbandonedAt() != null) {
            return "abandoned";
        }
        if (form == null) {
            return "draft";
        }
        if (Boolean.TRUE.equals(form.isDraft())) {
            return "draft";
        }
        if (Boolean.TRUE.equals(form.isPending())) {
            return "pending";
        }
        if (Boolean.TRUE.equals(form.isRejected())) {
            return "rejected";
        }
        if (Boolean.TRUE.equals(form.isAwaitingFund())) {
            return "awaitingFund";
        }
        if (Boolean.TRUE.equals(form.isDisbursed())) {
            return "disbursed";
        }
        if (Boolean.TRUE.equals(form.isEconomicallySettled())) {
            return "settled";
        }
        return "abandoned";
    }

    public static String labelOf(String status) {
        return switch (status) {
            case "draft" -> "草稿";
            case "pending" -> "待审批";
            case "rejected" -> "已驳回";
            case "awaitingFund" -> "已生效 / 待放款";
            case "disbursed" -> "已放款";
            case "settled" -> "经济结清";
            default -> "已作废";
        };
    }
}
