package rmb.app.core.reimbursement;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.common.ApiRejection;
import rmb.domain.evidence.Invoice;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.ReimbursementLine;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.integration.ReimbursementEvidenceService;

/**
 * 报销填报的凭证选入、配对、解除与移出（UC-02-02 §7.1）。
 *
 * 两个入口、两种申请形式共用同一套本人、草稿、所属单据和来源归属校验。
 * 保存明细只调整行级配对，不通过明细并集选择或释放本单凭证。
 */
@Component
public class FilingEvidenceCommands {

    @Autowired
    private FilingAccess access;

    @Autowired
    private InvoiceCommands invoiceCommands;

    @Autowired
    private ReimbursementEvidenceService evidenceService;

    @Autowired
    private FilingLocks locks;

    public ReimbursementOrder selectDirect(Employee employee, long orderId, long invoiceId) {
        return select(access.requireOwnDirect(orderId, employee), employee, invoiceId);
    }

    public ReimbursementOrder selectAdvance(Employee employee, long orderId, long invoiceId) {
        return select(access.requireOwnAdvance(orderId, employee), employee, invoiceId);
    }

    public ReimbursementOrder pairDirect(Employee employee, long orderId, long lineId, long invoiceId) {
        return pair(access.requireOwnDirect(orderId, employee), employee, lineId, invoiceId);
    }

    public ReimbursementOrder pairAdvance(Employee employee, long orderId, long lineId, long invoiceId) {
        return pair(access.requireOwnAdvance(orderId, employee), employee, lineId, invoiceId);
    }

    public ReimbursementOrder unpairDirect(Employee employee, long orderId, long lineId, long invoiceId) {
        return unpair(access.requireOwnDirect(orderId, employee), employee, lineId, invoiceId);
    }

    public ReimbursementOrder unpairAdvance(Employee employee, long orderId, long lineId, long invoiceId) {
        return unpair(access.requireOwnAdvance(orderId, employee), employee, lineId, invoiceId);
    }

    public ReimbursementOrder removeDirect(Employee employee, long orderId, long invoiceId) {
        return remove(access.requireOwnDirect(orderId, employee), employee, invoiceId);
    }

    public ReimbursementOrder removeAdvance(Employee employee, long orderId, long invoiceId) {
        return remove(access.requireOwnAdvance(orderId, employee), employee, invoiceId);
    }

    private ReimbursementOrder select(ReimbursementOrder order, Employee employee, long invoiceId) {
        locks.lock(order);
        access.requireDraft(order);
        Invoice invoice = invoiceCommands.requireOwn(invoiceId, employee);
        locks.lock(invoice);
        evidenceService.selectEvidence(employee, order, invoice);
        return order;
    }

    private ReimbursementOrder pair(ReimbursementOrder order, Employee employee, long lineId, long invoiceId) {
        locks.lock(order);
        access.requireDraft(order);
        ReimbursementLine line = requireLine(order, lineId);
        Invoice invoice = invoiceCommands.requireOwn(invoiceId, employee);
        locks.lock(invoice);
        evidenceService.pairEvidence(employee, order, line, invoice);
        return order;
    }

    private ReimbursementOrder unpair(ReimbursementOrder order, Employee employee, long lineId, long invoiceId) {
        locks.lock(order);
        access.requireDraft(order);
        ReimbursementLine line = requireLine(order, lineId);
        Invoice invoice = invoiceCommands.requireOwn(invoiceId, employee);
        locks.lock(invoice);
        evidenceService.unpairEvidence(employee, order, line, invoice);
        return order;
    }

    private ReimbursementOrder remove(ReimbursementOrder order, Employee employee, long invoiceId) {
        locks.lock(order);
        access.requireDraft(order);
        Invoice invoice = invoiceCommands.requireOwn(invoiceId, employee);
        locks.lock(invoice);
        evidenceService.removeEvidence(employee, order, invoice);
        return order;
    }

    private ReimbursementLine requireLine(ReimbursementOrder order, long lineId) {
        for (ReimbursementLine line : order.getLines()) {
            if (line.getId() != null && line.getId() == lineId) {
                return line;
            }
        }
        throw ApiRejection.badRequest("REIMBURSEMENT_LINE_NOT_FOUND", "报销明细不属于本单");
    }
}
