package rmb.domain.authorder.port;

import java.math.BigDecimal;

// 审批参与者解析所需的最小上下文。只承载路由所需事实，不承载审批策略。
public final class ApprovalActorContext {

    private final Long applicationId;
    private final Long formId;
    private final String applicantId;
    private final String costCenter;
    private final BigDecimal amount;

    public ApprovalActorContext(Long applicationId, Long formId, String applicantId, String costCenter, BigDecimal amount) {
        this.applicationId = applicationId;
        this.formId = formId;
        this.applicantId = applicantId;
        this.costCenter = costCenter;
        this.amount = amount;
    }

    public Long getApplicationId() {
        return applicationId;
    }

    public Long getFormId() {
        return formId;
    }

    public String getApplicantId() {
        return applicantId;
    }

    public String getCostCenter() {
        return costCenter;
    }

    public BigDecimal getAmount() {
        return amount;
    }
}
