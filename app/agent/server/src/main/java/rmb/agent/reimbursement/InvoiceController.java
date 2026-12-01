package rmb.agent.reimbursement;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import rmb.agent.channel.Actions;
import rmb.agent.channel.Facts;
import rmb.agent.channel.Subjects;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.core.reimbursement.InvoiceCommands;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.domain.evidence.Invoice;
import rmb.domain.evidence.InvoiceCheck;
import rmb.domain.evidence.InvoiceDAO;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.ReimbursementOrderDAO;

/**
 * 收票与验真（UC-16-01）：助手侧的收票入口。
 *
 * 收票即向税务机关验真并判定准入；被拒票据按实际票面整体纠正后重验（V2–V5）。
 * 命令与页面通道共用 {@code InvoiceCommands}，验真口径只有一份。
 */
@RestController
@RequestMapping("/api/agent/invoices")
public class InvoiceController {

    private static final String EMPLOYEE_SOURCE = "rmb.domain.organization.Employee";

    public record InvoiceRequest(String invoiceNo, String invoiceCode, Date issuedAt, BigDecimal faceAmount,
            String faceCurrency, String buyerName, String buyerTaxpayerNo) {
    }

    @Autowired
    private InvoiceCommands commands;

    @Autowired
    private InvoiceDAO invoiceDAO;

    @Autowired
    private ReimbursementOrderDAO orderDAO;

    @Autowired
    private Subjects subjects;

    @Autowired
    private Actions actions;

    @GetMapping
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional(readOnly = true)
    public Facts.InvoiceList list() {
        Employee employee = subjects.requireEmployee();
        List<Facts.Invoice> items = new ArrayList<>();
        for (Invoice invoice : invoiceDAO.ofOwner(employee.getId(), EMPLOYEE_SOURCE)) {
            items.add(factOf(invoice));
        }
        items.sort(Comparator.comparing(Facts.Invoice::id, Comparator.reverseOrder()));
        return new Facts.InvoiceList(Instant.now().toString(), items);
    }

    // 收票：验真通过即准入，被拒给出原因
    @PostMapping
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public Facts.Invoice receive(@RequestBody InvoiceRequest req) {
        Employee employee = subjects.requireEmployee();
        return factOf(commands.receive(employee, inputOf(req)));
    }

    // 纠正后重验（V2–V5）：只对被拒票据有意义
    @PostMapping("/{id}/recheck")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public Facts.Invoice recheck(@PathVariable long id, @RequestBody InvoiceRequest req) {
        Employee employee = subjects.requireEmployee();
        return factOf(commands.recheck(employee, id, inputOf(req)));
    }

    private InvoiceCommands.InvoiceInput inputOf(InvoiceRequest req) {
        return new InvoiceCommands.InvoiceInput(req.invoiceNo(), req.invoiceCode(), req.issuedAt(),
                req.faceAmount(), req.faceCurrency(), req.buyerName(), req.buyerTaxpayerNo());
    }

    private Facts.Invoice factOf(Invoice invoice) {
        InvoiceCheck lastCheck = null;
        for (InvoiceCheck check : invoice.getChecks()) {
            lastCheck = check;
        }
        String status = Boolean.TRUE.equals(invoice.isAdmitted()) ? "admitted"
                : Boolean.TRUE.equals(invoice.isRejected()) ? "rejected" : "received";
        boolean occupied = Boolean.TRUE.equals(
                orderDAO.isEvidenceOccupied(invoice.getId(), "rmb.domain.evidence.Invoice"));
        return new Facts.Invoice(invoice.getId(), invoice.getInvoiceNo(), invoice.getInvoiceCode(),
                iso(invoice.getIssuedAt()),
                invoice.getFaceAmount() == null ? null : invoice.getFaceAmount().toPlainString(),
                invoice.getFaceCurrency(), status, occupied,
                lastCheck == null ? null : lastCheck.getRejectedReason(),
                actions.forInvoice(status, occupied));
    }

    private static String iso(Date value) {
        return value == null ? null : value.toInstant().toString();
    }
}
