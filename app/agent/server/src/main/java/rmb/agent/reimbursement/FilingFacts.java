package rmb.agent.reimbursement;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.domain.authorder.AdvanceApplicationForm;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationDAO;
import rmb.domain.evidence.Invoice;
import rmb.domain.reimbursement.ExpenseEntry;
import rmb.domain.reimbursement.LineInvoice;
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

    public Facts.Filing of(ReimbursementOrder order, boolean withLines) {
        List<Facts.FilingLine> lines = new ArrayList<>();
        java.math.BigDecimal total = java.math.BigDecimal.ZERO;
        for (ReimbursementLine line : order.getLines()) {
            total = total.add(line.getReimburseAmount().getAmount());
            if (withLines) {
                lines.add(lineOf(line));
            }
        }
        String status = statusOf(order);
        // 备用金填报不在单上冗余事由与收款账户：回查所引用申请的生效方案（与页面投影同口径）
        String purpose = order.getPurpose();
        String costCenterName = order.getCostCenterName();
        String receivingAccountNo = order.getReceivingAccountNo();
        String receivingAccountName = order.getReceivingAccountName();
        if (order.getSourceApplication() != null) {
            ExpenseApplication application = applicationDAO.findById(order.getSourceApplication().getId());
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
                lines,
                actions.forFiling(status));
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
        for (LineInvoice claimed : line.getClaimedInvoices()) {
            Invoice invoice = claimed.getInvoice();
            invoices.add(new Facts.InvoiceRef(invoice.getId(), invoice.getInvoiceNo(),
                    invoice.getInvoiceCode()));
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

    private static String iso(java.util.Date value) {
        return value == null ? null : value.toInstant().toString();
    }
}
