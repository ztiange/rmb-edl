package rmb.app.reimbursement;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Objects;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.common.ApiRejection;
import rmb.app.core.reimbursement.InvoiceCommands;
import rmb.domain.evidence.Invoice;
import rmb.domain.evidence.InvoiceCheck;
import rmb.domain.evidence.InvoiceDAO;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.ReimbursementOrderDAO;
import rmb.domain.reimbursement.integration.InvoiceReceiptService;

// 收票与准入（步骤 9，UC-16-01）：本人登记票据，按公司登记资料验真、核对抬头并查重；
// 被拒票据可纠正票面后重验，已准入票据所在占用由报销填报征召。
@RestController
@RequestMapping("/api/reimbursement/invoices")
public class InvoiceController {

    private static final String EMPLOYEE_SOURCE = "rmb.domain.organization.Employee";

    public record InvoiceRequest(String invoiceNo, String invoiceCode, Date issuedAt, BigDecimal faceAmount,
            String faceCurrency, String buyerName, String buyerTaxpayerNo) {
    }

    public record InvoiceDto(Long id, String invoiceNo, String invoiceCode, Date issuedAt, BigDecimal faceAmount,
            String faceCurrency, String buyerName, String buyerTaxpayerNo,
            String status, String statusLabel, boolean occupied,
            Date checkedAt, String rejectionReason, String duplicateInvoiceNo) {
    }

    @Autowired
    private InvoiceCommands commands;

    @Autowired
    private InvoiceDAO invoiceDAO;

    @Autowired
    private ReimbursementOrderDAO orderDAO;

    @Autowired
    private CurrentEmployee currentEmployee;

    @GetMapping
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional(readOnly = true)
    public List<InvoiceDto> list() {
        Employee employee = currentEmployee.require();
        List<InvoiceDto> items = new ArrayList<>();
        for (Invoice invoice : invoiceDAO.ofOwner(employee.getId(), EMPLOYEE_SOURCE)) {
            items.add(toDto(invoice));
        }
        items.sort(Comparator.comparing(InvoiceDto::id, Comparator.reverseOrder()));
        return items;
    }

    @PostMapping
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public InvoiceDto receive(@RequestBody InvoiceRequest req) {
        Employee employee = currentEmployee.require();
        return toDto(commands.receive(employee, inputOf(req)));
    }

    // V2–V5：被拒票据按实际票面整体纠正后重验；已准入票据票面定格，领域规则兜底。
    @PostMapping("/{id}/recheck")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public InvoiceDto recheck(@PathVariable long id, @RequestBody InvoiceRequest req) {
        Employee employee = currentEmployee.require();
        return toDto(commands.recheck(employee, id, inputOf(req)));
    }

    private InvoiceCommands.InvoiceInput inputOf(InvoiceRequest req) {
        return new InvoiceCommands.InvoiceInput(req.invoiceNo(), req.invoiceCode(), req.issuedAt(),
                req.faceAmount(), req.faceCurrency(), req.buyerName(), req.buyerTaxpayerNo());
    }

    private InvoiceDto toDto(Invoice invoice) {
        InvoiceCheck lastCheck = null;
        for (InvoiceCheck check : invoice.getChecks()) {
            lastCheck = check;
        }
        String status = Boolean.TRUE.equals(invoice.isAdmitted()) ? "admitted"
                : Boolean.TRUE.equals(invoice.isRejected()) ? "rejected" : "received";
        String label = switch (status) {
            case "admitted" -> "已准入";
            case "rejected" -> "被拒";
            default -> "待校验";
        };
        return new InvoiceDto(invoice.getId(), invoice.getInvoiceNo(), invoice.getInvoiceCode(),
                invoice.getIssuedAt(), invoice.getFaceAmount(), invoice.getFaceCurrency(),
                invoice.getBuyerName(), invoice.getBuyerTaxpayerNo(),
                status, label,
                Boolean.TRUE.equals(orderDAO.isEvidenceOccupied(invoice.getId(), "rmb.domain.evidence.Invoice")),
                lastCheck == null ? null : lastCheck.getCheckedAt(),
                lastCheck == null ? null : lastCheck.getRejectedReason(),
                lastCheck == null || lastCheck.getDuplicate() == null ? null
                        : lastCheck.getDuplicate().getInvoiceNo());
    }
}
