package rmb.app.authorder;

import java.math.BigDecimal;
import java.util.Date;
import java.util.Objects;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import edu.fudan.mylang.pf.IObjectFactory;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.expenseaccount.ExpenseCurrentAccount;
import rmb.domain.expenseaccount.ExpenseCurrentAccountDAO;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.organization.Employee;

// 备用金结清的视图投影：结清清单、发起与声明、余额与退款任务详情共用一份字段口径。
@Component
public class AdvanceSettlementView {

    public record AdvanceSettlementDto(Long applicationId, String applicantEmployeeId, String applicantName,
            String purpose, String costCenter, String costCenterName,
            BigDecimal amount, String currency,
            BigDecimal balance, String direction, String directionLabel,
            String status, String statusLabel,
            String receivingAccountNo, String receivingAccountName,
            Long refundArrangementId, BigDecimal refundAmount,
            String refundStatus, String refundStatusLabel,
            String refundDeclaredBy, Date refundDeclaredAt,
            Long supplementArrangementId, BigDecimal supplementAmount,
            String supplementStatus, String supplementStatusLabel,
            boolean owner, boolean canInitiateRefund, boolean canDeclareRefund) {
    }

    @Autowired
    private ExpenseCurrentAccountDAO accountDAO;

    @Autowired
    private FundArrangementDAO arrangementDAO;

    @Autowired
    private IObjectFactory objectFactory;

    public AdvanceSettlementDto toDto(AdvanceApplication advance, Employee employee) {
        boolean owner = isOwner(advance, employee);
        boolean settled = Boolean.TRUE.equals(advance.isEconomicallySettled());
        ApplicationProposal proposal = advance.getEffectiveProposal();
        ExpenseCurrentAccount account = accountDAO.findByApplication(advance.getId(), sourceOf(advance));
        BigDecimal balance = account == null || account.getBalance() == null ? null
                : account.getBalance().getAmount();
        String direction = directionOf(balance);
        FundArrangement refund = arrangementDAO.findRefundBySource(advance.getId(), sourceOf(advance));
        FundArrangement supplement = arrangementDAO.findSupplementBySource(advance.getId(),
                sourceOf(advance));
        return new AdvanceSettlementDto(
                advance.getId(),
                applicantEmployeeIdOf(advance),
                advance.getApplicant() == null ? null : advance.getApplicant().getName(),
                proposal == null ? null : proposal.getPurpose(),
                proposal == null ? null : proposal.getCostCenter(),
                proposal == null ? null : proposal.getCostCenterName(),
                proposal == null || proposal.getAmount() == null ? null : proposal.getAmount().getAmount(),
                proposal == null || proposal.getAmount() == null ? null : proposal.getAmount().getCurrency(),
                balance,
                direction,
                directionLabelOf(direction),
                settled ? "settled" : "disbursed",
                settled ? "经济结清" : "已放款",
                proposal == null || proposal.getReceivingAccount() == null ? null
                        : proposal.getReceivingAccount().getAccountNo(),
                proposal == null || proposal.getReceivingAccount() == null ? null
                        : proposal.getReceivingAccount().getAccountName(),
                refund == null ? null : refund.getId(),
                refund == null || refund.getAmount() == null ? null : refund.getAmount().getAmount(),
                refund == null ? null : statusOf(refund),
                refund == null ? null : statusLabelOf(statusOf(refund), "refund"),
                refund == null ? null : refund.getDeclaredBy(),
                refund == null ? null : refund.getDeclaredAt(),
                supplement == null ? null : supplement.getId(),
                supplement == null || supplement.getAmount() == null ? null : supplement.getAmount().getAmount(),
                supplement == null ? null : statusOf(supplement),
                supplement == null ? null : statusLabelOf(statusOf(supplement), "supplement"),
                owner,
                !settled && refund == null && "refund".equals(direction),
                owner && refund != null && Boolean.TRUE.equals(refund.isPending()));
    }

    public boolean isOwner(AdvanceApplication application, Employee employee) {
        return application.getApplicant() != null
                && Objects.equals(application.getApplicant().getId(), employee.getId())
                && "rmb.domain.organization.Employee".equals(application.getApplicant().getSource());
    }

    // 申请人 ref 存的是员工档案主键而非工号；页面展示与核对须用工号
    private String applicantEmployeeIdOf(AdvanceApplication application) {
        if (application.getApplicant() == null || !"rmb.domain.organization.Employee"
                .equals(application.getApplicant().getSource())) {
            return null;
        }
        Employee applicant = objectFactory.get(Employee.class, application.getApplicant().getId());
        return applicant == null ? null : applicant.getEmployeeId();
    }

    private String sourceOf(AdvanceApplication application) {
        return AdvanceApplication.class.getName();
    }

    private String directionOf(BigDecimal balance) {
        if (balance == null || balance.signum() == 0) {
            return "square";
        }
        return balance.signum() > 0 ? "refund" : "supplement";
    }

    private String directionLabelOf(String direction) {
        return switch (direction) {
            case "refund" -> "员工需退款给公司";
            case "supplement" -> "公司需补付员工";
            default -> "两清";
        };
    }

    private String statusOf(FundArrangement arrangement) {
        if (Boolean.TRUE.equals(arrangement.isMatched())) {
            return "matched";
        }
        if (Boolean.TRUE.equals(arrangement.isDeclared())) {
            return "declared";
        }
        return "pending";
    }

    private String statusLabelOf(String status, String purpose) {
        return switch (status) {
            case "matched" -> "已匹配";
            case "declared" -> "supplement".equals(purpose) ? "已补付，待核对" : "已执行确认，待匹配到账";
            default -> "待办理";
        };
    }
}
