package rmb.app.reimbursement;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.domain.authorder.AdvanceApplicationForm;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationDAO;
import rmb.domain.evidence.Invoice;
import rmb.domain.evidence.InvoiceDAO;
import rmb.domain.reimbursement.ExpenseEntry;
import rmb.domain.reimbursement.ReimbursementLine;
import rmb.domain.reimbursement.ReimbursementOrder;

// 报销单视图投影：直报、备用金填报与审批详情共用一份字段口径，避免同一张单在不同入口
// 出现不同字段或不同口径。备用金报销单不在单上冗余事由、归属名与收款账户，
// 投影时回查所引用申请的生效方案与放款账户（UC-02-02 步骤 1–4）。
@Component
public class FilingView {

    public record InvoiceRefDto(Long id, String invoiceNo, String invoiceCode, BigDecimal faceAmount,
            String faceCurrency) {
    }

    public record LineDto(Long id, Long entryId, Date occurredAt, BigDecimal amount, String currency,
            String scene, String expenseType, String paymentMethod, BigDecimal reimburseAmount,
            List<InvoiceRefDto> invoices) {
    }

    // 列表、详情与审批查看共用：状态为报销单生命周期，驳回期间仍是草稿但单列驳回结论与轮次。
    public record FilingDto(Long id, String purpose, String costCenter, String costCenterName,
            String status, String statusLabel, Integer roundNo, String currency,
            String receivingAccountNo, String receivingAccountName,
            BigDecimal reimburseTotal, Integer lineCount,
            Date submittedAt, Date effectiveAt, String rejectedBy, Date rejectedAt, String rejectReason,
            String abandonedBy, Date abandonedAt, String abandonReason,
            Long sourceApplicationId, List<InvoiceRefDto> selectedInvoices,
            List<InvoiceRefDto> unpairedInvoices, List<LineDto> lines) {
    }

    @Autowired
    private ExpenseApplicationDAO applicationDAO;

    @Autowired
    private InvoiceDAO invoiceDAO;

    public FilingDto toDto(ReimbursementOrder order, boolean withLines) {
        BigDecimal total = BigDecimal.ZERO;
        List<LineDto> lines = new ArrayList<>();
        Set<Long> pairedIds = new HashSet<>();
        for (ReimbursementLine line : order.getLines()) {
            total = total.add(line.getReimburseAmount().getAmount());
            for (var evidence : line.getPairedEvidences()) {
                pairedIds.add(evidence.getId());
            }
            if (withLines) {
                lines.add(toDto(line));
            }
        }
        List<InvoiceRefDto> selectedInvoices = new ArrayList<>();
        List<InvoiceRefDto> unpairedInvoices = new ArrayList<>();
        for (var evidence : order.getSelectedEvidences()) {
            InvoiceRefDto invoice = invoiceOf(evidence.getId(), evidence.getSource());
            if (invoice != null) {
                selectedInvoices.add(invoice);
                if (!pairedIds.contains(invoice.id())) {
                    unpairedInvoices.add(invoice);
                }
            }
        }
        Comparator<InvoiceRefDto> invoiceOrder = Comparator.comparing(InvoiceRefDto::id);
        selectedInvoices.sort(invoiceOrder);
        unpairedInvoices.sort(invoiceOrder);
        String purpose = order.getPurpose();
        String costCenterName = order.getCostCenterName();
        String receivingAccountNo = order.getReceivingAccountNo();
        String receivingAccountName = order.getReceivingAccountName();
        Long sourceApplicationId = order.getSourceApplication() == null ? null : order.getSourceApplication().getId();
        if (sourceApplicationId != null) {
            ExpenseApplication application = applicationDAO.findById(sourceApplicationId);
            ApplicationProposal proposal = application == null ? null : application.getEffectiveProposal();
            AdvanceApplicationForm form = proposal == null ? null : proposal.getAdvanceForm();
            if (proposal != null) {
                purpose = proposal.getPurpose();
                costCenterName = proposal.getCostCenterName();
            }
            if (form != null && form.getReceivingAccount() != null) {
                receivingAccountNo = form.getReceivingAccount().getAccountNo();
                receivingAccountName = form.getReceivingAccount().getAccountName();
            }
        }
        String status = statusOf(order);
        return new FilingDto(order.getId(), purpose, order.getCostCenter(), costCenterName,
                status, statusLabel(status), order.getRoundNo(), order.getCurrency(),
                receivingAccountNo, receivingAccountName, total, order.getLines().size(),
                order.getSubmittedAt(), order.getEffectiveAt(),
                order.getRejectedBy(), order.getRejectedAt(), order.getRejectReason(),
                order.getAbandonedBy(), order.getAbandonedAt(), order.getAbandonReason(),
                sourceApplicationId, selectedInvoices, unpairedInvoices, lines);
    }

    private LineDto toDto(ReimbursementLine line) {
        List<InvoiceRefDto> invoices = new ArrayList<>();
        for (var evidence : line.getPairedEvidences()) {
            InvoiceRefDto invoice = invoiceOf(evidence.getId(), evidence.getSource());
            if (invoice != null) {
                invoices.add(invoice);
            }
        }
        invoices.sort(Comparator.comparing(InvoiceRefDto::id));
        ExpenseEntry entry = line.getExpenseEntry();
        return new LineDto(line.getId(), entry.getId(), entry.getOccurredAt(),
                entry.getAmount().getAmount(), entry.getAmount().getCurrency(),
                entry.getScene(), entry.getExpenseType(), entry.getPaymentMethod(),
                line.getReimburseAmount().getAmount(), invoices);
    }

    private InvoiceRefDto invoiceOf(Long id, String source) {
        if (!"rmb.domain.evidence.Invoice".equals(source)) {
            return null;
        }
        Invoice invoice = invoiceDAO.findById(id);
        return invoice == null ? null : new InvoiceRefDto(invoice.getId(), invoice.getInvoiceNo(),
                invoice.getInvoiceCode(), invoice.getFaceAmount(), invoice.getFaceCurrency());
    }

    // 驳回后报销单回草稿，但保留上一轮驳回结论；状态单列 rejected 以便页面提示修订。
    private String statusOf(ReimbursementOrder order) {
        if (Boolean.TRUE.equals(order.isAbandoned())) {
            return "abandoned";
        }
        if (Boolean.TRUE.equals(order.isSettled())) {
            return "settled";
        }
        if (Boolean.TRUE.equals(order.isEffective())) {
            return "effective";
        }
        if (Boolean.TRUE.equals(order.isSubmitted())) {
            return "submitted";
        }
        return order.getRejectedAt() == null ? "draft" : "rejected";
    }

    private String statusLabel(String status) {
        return switch (status) {
            case "draft" -> "草稿";
            case "rejected" -> "已驳回";
            case "submitted" -> "待审批";
            case "effective" -> "已认账";
            case "settled" -> "已结清";
            default -> "已作废";
        };
    }
}
