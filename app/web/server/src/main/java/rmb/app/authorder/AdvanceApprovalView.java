package rmb.app.authorder;

import java.math.BigDecimal;
import java.util.Date;
import java.util.List;

import org.springframework.stereotype.Component;

import rmb.app.core.workflow.TaskAction;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.domain.organization.DutyCode;

// 备用金审批的视图投影：审批工作台与任务详情共用一份字段口径。
// 金额与事由取流程实例的提交时快照：驳回修订后当前方案已换成下一轮草稿，回查单据会显示别的内容。
@Component
public class AdvanceApprovalView {

    public record PendingApprovalDto(Long id, String applicantId, String applicantName,
            String purpose, String costCenter, String costCenterName,
            BigDecimal amount, String currency, Integer roundNo, String dutyCode, String dutyLabel,
            Date submittedAt, String outcome, List<TaskAction> actions) {
    }

    public PendingApprovalDto toDto(ExpenseApplicationApproval approval) {
        ApplicationProposal proposal = approval.getProposal();
        ExpenseApplication application = proposal == null ? null : proposal.getApplication();
        String purpose = approval.getPurpose() != null ? approval.getPurpose()
                : proposal == null ? null : proposal.getPurpose();
        String currency = approval.getCurrency() != null ? approval.getCurrency()
                : proposal == null || proposal.getAmount() == null ? null : proposal.getAmount().getCurrency();
        Integer roundNo = approval.getRoundNo() != null ? approval.getRoundNo()
                : proposal == null ? null : proposal.getSequenceNo();
        Date submittedAt = approval.getSubmittedAt() != null ? approval.getSubmittedAt() : approval.getStartDate();
        return new PendingApprovalDto(
                approval.getId(),
                approval.getApplicantId(),
                applicantNameOf(application),
                purpose,
                approval.getCostCenter(),
                proposal == null ? null : proposal.getCostCenterName(),
                approval.getAmount(),
                currency,
                roundNo,
                approval.getDutyCode() == null ? null : approval.getDutyCode().name(),
                dutyLabelOf(approval.getDutyCode()),
                submittedAt,
                approval.getOutcome(),
                TaskAction.APPROVAL);
    }

    // 申请人姓名取 ref 快照，不 join 员工档案（跨上下文引用只保存身份与快照）
    private String applicantNameOf(ExpenseApplication application) {
        return application == null || application.getApplicant() == null ? null
                : application.getApplicant().getName();
    }

    // 职责码随版本由代码声明，界面文案在此集中映射，不入库
    private String dutyLabelOf(DutyCode code) {
        if (code == null) {
            return null;
        }
        return switch (code) {
            case financeApproval -> "财务审批";
            case cashier -> "出纳";
        };
    }
}
