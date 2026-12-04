package rmb.app.support;

import rmb.domain.authorder.AdvanceApplication;

// 备用金申请状态码：页面列表与助手读侧共用同一份判定。
// 状态是模型事实（申请生命周期），不是某个入口的投影细节；
// 两处各写一遍会在新增状态时给出不同答案，因此单独收在这里。
public final class AdvanceApplicationStatus {

    private AdvanceApplicationStatus() {
    }

    // 申请已作废时以作废终态优先；其余状态直接取备用金申请生命周期。
    public static String of(AdvanceApplication application) {
        if (application.getAbandonedAt() != null) {
            return "abandoned";
        }
        if (Boolean.TRUE.equals(application.isDraft())) {
            return "draft";
        }
        if (Boolean.TRUE.equals(application.isPending())) {
            return "pending";
        }
        if (Boolean.TRUE.equals(application.isRejected())) {
            return "rejected";
        }
        if (Boolean.TRUE.equals(application.isAwaitingFund())) {
            return "awaitingFund";
        }
        if (Boolean.TRUE.equals(application.isDisbursed())) {
            return "disbursed";
        }
        if (Boolean.TRUE.equals(application.isRefundRequested())) {
            return "refundRequested";
        }
        if (Boolean.TRUE.equals(application.isRefundDeclared())) {
            return "refundDeclared";
        }
        if (Boolean.TRUE.equals(application.isEconomicallySettled())) {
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
            case "refundRequested" -> "退款待办理";
            case "refundDeclared" -> "退款已办理";
            case "settled" -> "经济结清";
            default -> "已作废";
        };
    }
}
