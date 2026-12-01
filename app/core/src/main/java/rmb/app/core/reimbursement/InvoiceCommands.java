package rmb.app.core.reimbursement;

import java.math.BigDecimal;
import java.util.Date;
import java.util.Objects;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.common.ApiRejection;
import rmb.domain.evidence.Invoice;
import rmb.domain.evidence.InvoiceDAO;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.integration.InvoiceReceiptService;

/**
 * 收票的命令编排（UC-16-01）：页面通道与助手通道共用。
 *
 * 收票即向税务机关验真并判定准入；被拒票据按实际票面整体纠正后重验（V2–V5），
 * 已准入票据票面定格，纠正由领域规则兜底。
 */
@Component
public class InvoiceCommands {

    private static final String EMPLOYEE_SOURCE = "rmb.domain.organization.Employee";

    public record InvoiceInput(String invoiceNo, String invoiceCode, Date issuedAt, BigDecimal faceAmount,
            String faceCurrency, String buyerName, String buyerTaxpayerNo) {
    }

    @Autowired
    private InvoiceDAO invoiceDAO;

    @Autowired
    private InvoiceReceiptService receiptService;

    @Autowired
    private FilingLocks locks;

    public Invoice receive(Employee employee, InvoiceInput input) {
        requireMaterial(input);
        return receiptService.receiveAndCheck(employee, trim(input.invoiceNo()), trim(input.invoiceCode()),
                input.issuedAt(), input.faceAmount(), currency(input.faceCurrency()),
                trim(input.buyerName()), trim(input.buyerTaxpayerNo()), new Date());
    }

    // 纠正后重验：只对被拒票据有意义，已准入的票面定格由领域拒绝
    public Invoice recheck(Employee employee, long id, InvoiceInput input) {
        Invoice invoice = requireOwn(id, employee);
        locks.lock(invoice);
        requireMaterial(input);
        receiptService.recheck(employee, invoice, trim(input.invoiceNo()), trim(input.invoiceCode()),
                input.issuedAt(), input.faceAmount(), currency(input.faceCurrency()),
                trim(input.buyerName()), trim(input.buyerTaxpayerNo()), new Date());
        return invoice;
    }

    public Invoice requireOwn(long id, Employee employee) {
        Invoice invoice = invoiceDAO.findById(id);
        if (invoice == null || invoice.getOwner() == null
                || !Objects.equals(invoice.getOwner().getId(), employee.getId())
                || !EMPLOYEE_SOURCE.equals(invoice.getOwner().getSource())) {
            throw ApiRejection.notFound("INVOICE_NOT_FOUND", "票据不存在");
        }
        return invoice;
    }

    private void requireMaterial(InvoiceInput input) {
        if (trim(input.invoiceNo()).isEmpty()) {
            throw ApiRejection.badRequest("INVOICE_NO_REQUIRED", "请输入发票号码");
        }
        if (input.issuedAt() == null) {
            throw ApiRejection.badRequest("ISSUED_AT_REQUIRED", "请选择开票日期");
        }
        if (input.faceAmount() == null || input.faceAmount().signum() <= 0) {
            throw ApiRejection.badRequest("FACE_AMOUNT_REQUIRED", "请输入大于零的票面金额");
        }
        if (trim(input.buyerName()).isEmpty()) {
            throw ApiRejection.badRequest("BUYER_NAME_REQUIRED", "请输入购买方名称");
        }
        if (trim(input.buyerTaxpayerNo()).isEmpty()) {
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
}
