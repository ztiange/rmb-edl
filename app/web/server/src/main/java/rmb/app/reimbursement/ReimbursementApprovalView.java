package rmb.app.reimbursement;

import java.math.BigDecimal;
import java.util.Date;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.core.workflow.TaskAction;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationDAO;
import rmb.domain.organization.DutyCode;
import rmb.domain.reimbursement.ReimbursementApproval;
import rmb.domain.reimbursement.ReimbursementOrder;

// 报销审批的视图投影：审批工作台与任务详情共用一份字段口径。
@Component
public class ReimbursementApprovalView {

    public record PendingApprovalDto(Long id, Long filingId, String applicantId, String applicantName,
            String purpose, String costCenter, String costCenterName,
            BigDecimal amount, String currency, Integer roundNo, String dutyCode, String dutyLabel,
            Date submittedAt, String outcome, List<TaskAction> actions) {
    }

    @Autowired
    private ExpenseApplicationDAO applicationDAO;

    public PendingApprovalDto toDto(ReimbursementApproval approval) {
        ReimbursementOrder filing = approval.getFiling();
        String purpose = approval.getPurpose();
        String costCenterName = filing == null ? null : filing.getCostCenterName();
        // 备用金报销单不在单上冗余事由与归属名，审批视图回查申请生效方案（同 AdvanceFilingController.toDto）
        if (filing != null && filing.getSourceApplication() != null
                && (purpose == null || costCenterName == null)) {
            ExpenseApplication application = applicationDAO.findById(filing.getSourceApplication().getId());
            ApplicationProposal proposal = application == null ? null : application.getEffectiveProposal();
            if (proposal != null) {
                purpose = purpose == null ? proposal.getPurpose() : purpose;
                costCenterName = costCenterName == null ? proposal.getCostCenterName() : costCenterName;
            }
        }
        return new PendingApprovalDto(
                approval.getId(),
                filing == null ? null : filing.getId(),
                approval.getApplicantId(),
                filing == null || filing.getApplicant() == null ? null : filing.getApplicant().getName(),
                purpose,
                approval.getCostCenter(),
                costCenterName,
                approval.getAmount(),
                approval.getCurrency(),
                approval.getRoundNo(),
                approval.getDutyCode() == null ? null : approval.getDutyCode().name(),
                dutyLabelOf(approval.getDutyCode()),
                approval.getSubmittedAt(),
                approval.getOutcome(),
                TaskAction.APPROVAL);
    }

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
