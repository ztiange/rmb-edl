package rmb.app.authorder;

import java.math.BigDecimal;
import java.util.Date;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.support.AdvanceApplicationStatus;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.domain.authorder.ExpenseApplicationApprovalService;

// 备用金申请的视图投影：列表、详情与任务详情共用一份字段口径。
@Component
public class AdvanceApplicationView {

    public record AdvanceApplicationDto(Long id, String purpose, String costCenter, String costCenterName,
            BigDecimal amount, String currency, String status, String statusLabel,
            String receivingAccountNo, String receivingAccountName,
            Date draftedAt, Date submittedAt, Date effectiveAt,
            Long approvalId, String approvalOutcome, String approvalComment, Date approvalDecidedAt) {
    }

    @Autowired
    private ExpenseApplicationApprovalService approvalService;

    public AdvanceApplicationDto toDto(AdvanceApplication application) {
        ApplicationProposal proposal = application.getCurrentProposal();
        ExpenseApplicationApproval approval = proposal == null ? null : approvalService.approvalOf(proposal);
        String status = AdvanceApplicationStatus.of(application);
        return new AdvanceApplicationDto(
                application.getId(),
                proposal == null ? null : proposal.getPurpose(),
                proposal == null ? null : proposal.getCostCenter(),
                proposal == null ? null : proposal.getCostCenterName(),
                proposal == null || proposal.getAmount() == null ? null : proposal.getAmount().getAmount(),
                proposal == null || proposal.getAmount() == null ? null : proposal.getAmount().getCurrency(),
                status,
                AdvanceApplicationStatus.labelOf(status),
                proposal == null || proposal.getReceivingAccount() == null ? null
                        : proposal.getReceivingAccount().getAccountNo(),
                proposal == null || proposal.getReceivingAccount() == null ? null
                        : proposal.getReceivingAccount().getAccountName(),
                proposal == null ? null : proposal.getDraftedAt(),
                proposal == null ? null : proposal.getSubmittedAt(),
                application.getEffectiveAt(),
                approval == null ? null : approval.getId(),
                approval == null ? null : approval.getOutcome(),
                approval == null ? null : approval.getDecisionComment(),
                approval == null ? null : approval.getDecidedAt());
    }
}
