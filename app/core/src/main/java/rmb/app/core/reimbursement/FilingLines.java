package rmb.app.core.reimbursement;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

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

/**
 * 报销单明细的整单写入：直报填报与备用金填报共用。
 *
 * 两种填报只在「事由与归属从哪来」上不同（直报自己填、备用金沿生效方案定格），
 * 明细的解析、征召与金额规则完全一致——放在一处，免得两条链在票据与占用上给出不同结论。
 */
@Component
public class FilingLines {

    /** 一行的输入：消费主张 + 关联票据 + 报销金额（缺省沿用消费金额）。 */
    public record LineInput(Long entryId, List<Long> invoiceIds, BigDecimal reimburseAmount) {
    }

    private static final String CURRENCY = "CNY";

    @Autowired
    private ExpenseEntryDAO entryDAO;

    @Autowired
    private InvoiceDAO invoiceDAO;

    // 整单替换：先释放全部旧行（占用随之释放），再按输入重建
    public void replace(ReimbursementOrder order, Employee employee, List<LineInput> lines) {
        for (ReimbursementLine line : new ArrayList<>(order.getLines())) {
            order.removeLine(employee, line);
        }
        for (LineInput input : lines == null ? List.<LineInput>of() : lines) {
            ExpenseEntry entry = requireEntry(input.entryId());
            Money amount = input.reimburseAmount() == null ? copyMoney(entry.getAmount())
                    : money(input.reimburseAmount());
            order.addLine(employee, entry, invoicesOf(input.invoiceIds()), amount);
        }
    }

    private ExpenseEntry requireEntry(Long entryId) {
        ExpenseEntry entry = entryId == null ? null : entryDAO.findById(entryId);
        if (entry == null) {
            throw ApiRejection.badRequest("ENTRY_NOT_FOUND", "消费主张不存在");
        }
        return entry;
    }

    private List<Invoice> invoicesOf(List<Long> invoiceIds) {
        List<Invoice> invoices = new ArrayList<>();
        for (Long invoiceId : invoiceIds == null ? List.<Long>of() : invoiceIds) {
            Invoice invoice = invoiceId == null ? null : invoiceDAO.findById(invoiceId);
            if (invoice == null) {
                throw ApiRejection.badRequest("INVOICE_NOT_FOUND", "票据不存在");
            }
            invoices.add(invoice);
        }
        return invoices;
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
