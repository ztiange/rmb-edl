package rmb.app.core.reimbursement;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.common.ApiRejection;
import rmb.domain.Money;
import rmb.domain.evidence.Invoice;
import rmb.domain.evidence.InvoiceDAO;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.ExpenseEntry;
import rmb.domain.reimbursement.ExpenseEntryDAO;
import rmb.domain.reimbursement.ReimbursementLine;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.integration.ReimbursementEvidenceService;

/**
 * 报销单明细的整单写入：直报填报与备用金填报共用。
 *
 * 两种填报只在「事由与归属从哪来」上不同（直报自己填、备用金沿生效方案定格），
 * 明细的解析、配对与金额规则完全一致——放在一处，免得两条链在凭证与占用上给出不同结论。
 */
@Component
public class FilingLines {

    /** 一行的输入：消费主张 + 已选入本单的配对票据 + 报销金额（缺省沿用消费金额）。 */
    public record LineInput(Long entryId, List<Long> pairedInvoiceIds, BigDecimal reimburseAmount) {
    }

    private static final String CURRENCY = "CNY";

    @Autowired
    private ExpenseEntryDAO entryDAO;

    @Autowired
    private InvoiceDAO invoiceDAO;

    @Autowired
    private ReimbursementEvidenceService evidenceService;

    /*
     * 整单替换只替换明细与行级配对，不改本单已选凭证集合。
     * 所有输入先在内存中校验，再删除旧行；未出现在新行中的已选凭证继续留作本单未配对凭证。
     */
    public void replace(ReimbursementOrder order, Employee employee, List<LineInput> lines) {
        List<ResolvedLine> resolved = resolve(order, lines);
        for (ReimbursementLine line : new ArrayList<>(order.getLines())) {
            order.removeLine(employee, line);
        }
        for (ResolvedLine input : resolved) {
            Money amount = input.amount() == null ? copyMoney(input.entry().getAmount())
                    : money(input.amount());
            ReimbursementLine line = order.addLine(employee, input.entry(), amount);
            for (Invoice invoice : input.invoices()) {
                evidenceService.pairEvidence(employee, order, line, invoice);
            }
        }
    }

    private List<ResolvedLine> resolve(ReimbursementOrder order, List<LineInput> lines) {
        List<ResolvedLine> result = new ArrayList<>();
        Set<Long> entryIds = new HashSet<>();
        Set<Long> invoiceIds = new HashSet<>();
        for (LineInput input : lines == null ? List.<LineInput>of() : lines) {
            if (input == null) {
                throw ApiRejection.badRequest("LINE_REQUIRED", "报销明细不能为空");
            }
            ExpenseEntry entry = requireEntry(input.entryId());
            if (!entryIds.add(entry.getId())) {
                throw ApiRejection.badRequest("ENTRY_REUSED", "同一消费明细不能重复成行");
            }
            List<Invoice> invoices = invoicesOf(order, input.pairedInvoiceIds());
            for (Invoice invoice : invoices) {
                if (!invoiceIds.add(invoice.getId())) {
                    throw ApiRejection.badRequest("INVOICE_REUSED", "同一票据不能跨明细重复配对");
                }
            }
            result.add(new ResolvedLine(entry, invoices, input.reimburseAmount()));
        }
        return result;
    }

    private ExpenseEntry requireEntry(Long entryId) {
        ExpenseEntry entry = entryId == null ? null : entryDAO.findById(entryId);
        if (entry == null) {
            throw ApiRejection.badRequest("ENTRY_NOT_FOUND", "消费主张不存在");
        }
        return entry;
    }

    private List<Invoice> invoicesOf(ReimbursementOrder order, List<Long> invoiceIds) {
        List<Invoice> invoices = new ArrayList<>();
        for (Long invoiceId : invoiceIds == null ? List.<Long>of() : invoiceIds) {
            Invoice invoice = invoiceId == null ? null : invoiceDAO.findById(invoiceId);
            if (invoice == null) {
                throw ApiRejection.badRequest("INVOICE_NOT_FOUND", "票据不存在");
            }
            boolean selected = order.getSelectedEvidences().stream()
                    .anyMatch(ref -> "rmb.domain.evidence.Invoice".equals(ref.getSource())
                            && invoice.getId().equals(ref.getId()));
            if (!selected) {
                throw ApiRejection.badRequest("INVOICE_NOT_SELECTED", "票据须先选入本报销单");
            }
            invoices.add(invoice);
        }
        return invoices;
    }

    private record ResolvedLine(ExpenseEntry entry, List<Invoice> invoices, BigDecimal amount) {
    }

    private Money money(BigDecimal amount) {
        Money money = new Money();
        money.setAmount(amount);
        money.setCurrency(CURRENCY);
        return money;
    }

    private Money copyMoney(Money source) {
        return money(source.getAmount());
    }
}
