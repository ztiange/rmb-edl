package rmb.agent.reimbursement;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationDAO;
import rmb.domain.evidence.Invoice;
import rmb.domain.evidence.InvoiceDAO;
import rmb.domain.reimbursement.ExpenseEntry;
import rmb.domain.reimbursement.ReimbursementLine;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.agent.channel.Actions;
import rmb.agent.channel.Facts;

/**
 * 直报填报的事实投影（UC-02-03）。
 *
 * 与页面 DTO 分开：只给状态码与十进制金额字符串，不带页面文案与分页总数。
 * 状态判定与页面 {@code FilingView} 同口径——驳回后报销单回草稿但保留上一轮驳回结论，
 * 所以状态单列 rejected，助手才知道「这单能修订重提」而不是「还是干净草稿」。
 */
@Component
public class FilingFacts {

    @Autowired
    private Actions actions;

    @Autowired
    private ExpenseApplicationDAO applicationDAO;

    @Autowired
    private InvoiceDAO invoiceDAO;

    public Facts.Filing of(ReimbursementOrder order, boolean withLines) {
        List<Facts.FilingLine> lines = new ArrayList<>();
        Set<Long> pairedIds = new HashSet<>();
        java.math.BigDecimal total = java.math.BigDecimal.ZERO;
        for (ReimbursementLine line : order.getLines()) {
            total = total.add(line.getReimburseAmount().getAmount());
            for (var evidence : line.getPairedEvidences()) {
                pairedIds.add(evidence.getId());
            }
            if (withLines) {
                lines.add(lineOf(line));
            }
        }
        List<Facts.InvoiceRef> selectedInvoices = new ArrayList<>();
        List<Facts.InvoiceRef> unpairedInvoices = new ArrayList<>();
        for (var evidence : order.getSelectedEvidences()) {
            Facts.InvoiceRef invoice = invoiceOf(evidence.getId(), evidence.getSource());
            if (invoice != null) {
                selectedInvoices.add(invoice);
                if (!pairedIds.contains(invoice.id())) {
                    unpairedInvoices.add(invoice);
                }
            }
        }
        Comparator<Facts.InvoiceRef> invoiceOrder = Comparator.comparing(Facts.InvoiceRef::id);
        selectedInvoices.sort(invoiceOrder);
        unpairedInvoices.sort(invoiceOrder);
        String status = statusOf(order);
        // 事由与归属名称以单上定格值为准（备用金报销创建时按申请生效方案定格），单上为空才回查申请；
        // 备用金报销不在单上冗余收款账户，仍回查所引用申请的生效方案（与页面投影同口径）
        String purpose = order.getPurpose();
        String costCenterName = order.getCostCenterName();
        String receivingAccountNo = order.getReceivingAccountNo();
        String receivingAccountName = order.getReceivingAccountName();
        if (order.getSourceApplication() != null) {
            ExpenseApplication application = applicationDAO.findById(order.getSourceApplication().getId());
            ApplicationProposal proposal = application == null ? null : application.getEffectiveProposal();
            if (proposal != null) {
                purpose = purpose == null ? proposal.getPurpose() : purpose;
                costCenterName = costCenterName == null ? proposal.getCostCenterName() : costCenterName;
            }
            if (receivingAccountNo == null && proposal != null && proposal.getReceivingAccount() != null) {
                receivingAccountNo = proposal.getReceivingAccount().getAccountNo();
                receivingAccountName = proposal.getReceivingAccount().getAccountName();
            }
        }
        return new Facts.Filing(
                order.getId(),
                purpose,
                order.getCostCenter(),
                costCenterName,
                status,
                order.getRoundNo(),
                order.getCurrency(),
                receivingAccountNo,
                receivingAccountName,
                total.toPlainString(),
                order.getLines().size(),
                iso(order.getSubmittedAt()),
                iso(order.getEffectiveAt()),
                iso(order.getRejectedAt()),
                order.getRejectReason(),
                iso(order.getAbandonedAt()),
                order.getAbandonReason(),
                selectedInvoices,
                unpairedInvoices,
                lines,
                // 类别看单上的直报标志，不看有无来源申请：直报提交时申请同样生效，驳回回草稿后不能用它判类别
                actions.forFiling(status, Boolean.FALSE.equals(order.getDirectFiling())));
    }

    public String statusOf(ReimbursementOrder order) {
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

    private Facts.FilingLine lineOf(ReimbursementLine line) {
        ExpenseEntry entry = line.getExpenseEntry();
        List<Facts.InvoiceRef> invoices = new ArrayList<>();
        for (var evidence : line.getPairedEvidences()) {
            Facts.InvoiceRef invoice = invoiceOf(evidence.getId(), evidence.getSource());
            if (invoice != null) {
                invoices.add(invoice);
            }
        }
        invoices.sort(Comparator.comparing(Facts.InvoiceRef::id));
        return new Facts.FilingLine(
                line.getId(),
                entry == null ? null : entry.getId(),
                entry == null ? null : iso(entry.getOccurredAt()),
                entry == null || entry.getAmount() == null ? null : entry.getAmount().getAmount().toPlainString(),
                entry == null || entry.getAmount() == null ? null : entry.getAmount().getCurrency(),
                entry == null ? null : entry.getScene(),
                entry == null ? null : entry.getExpenseType(),
                entry == null ? null : entry.getPaymentMethod(),
                line.getReimburseAmount() == null ? null : line.getReimburseAmount().getAmount().toPlainString(),
                invoices);
    }

    private Facts.InvoiceRef invoiceOf(Long id, String source) {
        if (!"rmb.domain.evidence.Invoice".equals(source)) {
            return null;
        }
        Invoice invoice = invoiceDAO.findById(id);
        return invoice == null ? null
                : new Facts.InvoiceRef(invoice.getId(), invoice.getInvoiceNo(), invoice.getInvoiceCode());
    }

    private static String iso(java.util.Date value) {
        return value == null ? null : value.toInstant().toString();
    }
}
