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
import rmb.domain.evidence.Invoice;
import rmb.domain.evidence.InvoiceCheck;
import rmb.domain.evidence.InvoiceDAO;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.ReimbursementLineDAO;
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
    private InvoiceReceiptService receiptService;

    @Autowired
    private InvoiceDAO invoiceDAO;

    @Autowired
    private ReimbursementLineDAO lineDAO;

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
        requireMaterial(req);
        Invoice invoice = receiptService.receiveAndCheck(employee, trim(req.invoiceNo()), trim(req.invoiceCode()),
                req.issuedAt(), req.faceAmount(), currency(req.faceCurrency()), trim(req.buyerName()),
                trim(req.buyerTaxpayerNo()), new Date());
        return toDto(invoice);
    }

    // V2–V5：被拒票据按实际票面整体纠正后重验；已准入票据票面定格，领域规则兜底。
    @PostMapping("/{id}/recheck")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public InvoiceDto recheck(@PathVariable long id, @RequestBody InvoiceRequest req) {
        Employee employee = currentEmployee.require();
        Invoice invoice = requireOwn(id, employee);
        requireMaterial(req);
        receiptService.recheck(employee, invoice, trim(req.invoiceNo()), trim(req.invoiceCode()),
                req.issuedAt(), req.faceAmount(), currency(req.faceCurrency()), trim(req.buyerName()),
                trim(req.buyerTaxpayerNo()), new Date());
        return toDto(invoice);
    }

    private Invoice requireOwn(long id, Employee employee) {
        Invoice invoice = invoiceDAO.findById(id);
        if (invoice == null || invoice.getOwner() == null
                || !Objects.equals(invoice.getOwner().getId(), employee.getId())
                || !EMPLOYEE_SOURCE.equals(invoice.getOwner().getSource())) {
            throw ApiRejection.notFound("INVOICE_NOT_FOUND", "票据不存在");
        }
        return invoice;
    }

    private void requireMaterial(InvoiceRequest req) {
        if (trim(req.invoiceNo()).isEmpty()) {
            throw ApiRejection.badRequest("INVOICE_NO_REQUIRED", "请输入发票号码");
        }
        if (req.issuedAt() == null) {
            throw ApiRejection.badRequest("ISSUED_AT_REQUIRED", "请选择开票日期");
        }
        if (req.faceAmount() == null || req.faceAmount().signum() <= 0) {
            throw ApiRejection.badRequest("FACE_AMOUNT_REQUIRED", "请输入大于零的票面金额");
        }
        if (trim(req.buyerName()).isEmpty()) {
            throw ApiRejection.badRequest("BUYER_NAME_REQUIRED", "请输入购买方名称");
        }
        if (trim(req.buyerTaxpayerNo()).isEmpty()) {
            throw ApiRejection.badRequest("BUYER_TAXPAYER_NO_REQUIRED", "请输入购买方纳税人识别号");
        }
    }

    private String currency(String value) {
        String currency = trim(value);
        return currency.isEmpty() ? "CNY" : currency;
    }

    private String trim(String value) {
        return value == null ? "" : value.trim();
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
                status, label, Boolean.TRUE.equals(lineDAO.isInvoiceOccupied(invoice.getId())),
                lastCheck == null ? null : lastCheck.getCheckedAt(),
                lastCheck == null ? null : lastCheck.getRejectedReason(),
                lastCheck == null || lastCheck.getDuplicate() == null ? null
                        : lastCheck.getDuplicate().getInvoiceNo());
    }
}
