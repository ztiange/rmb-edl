package rmb.app.reimbursement;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.common.ApiRejection;
import rmb.domain.Money;
import rmb.domain.authorder.port.EmployeeProfilePort;
import rmb.domain.authorder.port.EmployeeReceivingAccount;
import rmb.domain.evidence.CompanyRegistration;
import rmb.domain.evidence.CompanyRegistrationDAO;
import rmb.domain.evidence.Invoice;
import rmb.domain.evidence.InvoiceDAO;
import rmb.domain.organization.CostCenter;
import rmb.domain.organization.Employee;
import rmb.domain.organization.ICostCenterCatalog;
import rmb.domain.reimbursement.DirectFilingCriteria;
import rmb.domain.reimbursement.ExpenseEntry;
import rmb.domain.reimbursement.ExpenseEntryDAO;
import rmb.domain.reimbursement.LineInvoice;
import rmb.domain.reimbursement.ReimbursementLine;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.ReimbursementOrderDAO;
import rmb.domain.reimbursement.integration.ReimbursementService;

// 直报填报（步骤 10，UC-02-03 步骤 1–6、V1–V7、REV-EXP-45/46）：
// 同一份草稿整单填写事由、归属、消费、票据与明细，一次提交同时成立申请、开户与报销单提交。
// 收款账户由系统按员工主数据取得并只读；草稿不产生申请与往来账户。本人办理，非本人按不存在处理。
@RestController
@RequestMapping("/api/reimbursement/direct-filings")
public class ReimbursementFilingController {

    private static final int MAX_PAGE_SIZE = 100;

    private static final String EMPLOYEE_SOURCE = "rmb.domain.organization.Employee";

    private static final String CURRENCY = "CNY";

    public record MaterialRequest(String purpose, String costCenter) {
    }

    public record AbandonRequest(String reason) {
    }

    public record LineRequest(Long entryId, List<Long> invoiceIds, BigDecimal reimburseAmount) {
    }

    // 整单保存：事由与归属随同明细一次替换；未显式给出报销金额时沿用消费金额。
    public record SaveRequest(String purpose, String costCenter, List<LineRequest> lines) {
    }

    public record CostCenterOption(String code, String name) {
    }

    public record OptionsDto(String employeeId, String employeeName,
            String receivingAccountNo, String receivingAccountName, List<CostCenterOption> costCenters,
            String companyName, String companyTaxpayerNo) {
    }

    public record InvoiceRefDto(Long id, String invoiceNo, String invoiceCode, BigDecimal faceAmount,
            String faceCurrency) {
    }

    public record LineDto(Long id, Long entryId, Date occurredAt, BigDecimal amount, String currency,
            String scene, String expenseType, String paymentMethod, BigDecimal reimburseAmount,
            List<InvoiceRefDto> invoices) {
    }

    // 列表与详情共用：状态为报销单生命周期，驳回期间仍是草稿但单列驳回结论与轮次。
    public record FilingDto(Long id, String purpose, String costCenter, String costCenterName,
            String status, String statusLabel, Integer roundNo, String currency,
            String receivingAccountNo, String receivingAccountName,
            BigDecimal reimburseTotal, Integer lineCount,
            Date submittedAt, Date effectiveAt, String rejectedBy, Date rejectedAt, String rejectReason,
            String abandonedBy, Date abandonedAt, String abandonReason,
            Long sourceApplicationId, List<LineDto> lines) {
    }

    @Autowired
    private ReimbursementService reimbursementService;

    @Autowired
    private ReimbursementOrderDAO orderDAO;

    @Autowired
    private ExpenseEntryDAO entryDAO;

    @Autowired
    private InvoiceDAO invoiceDAO;

    @Autowired
    private CompanyRegistrationDAO companyDAO;

    @Autowired
    private EmployeeProfilePort profilePort;

    @Autowired
    private ICostCenterCatalog costCenterCatalog;

    @Autowired
    private CurrentEmployee currentEmployee;

    @Autowired
    private IObjectFactory objectFactory;

    @GetMapping
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional(readOnly = true)
    public Map<String, Object> list(@RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        Employee employee = currentEmployee.require();
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);

        DirectFilingCriteria criteria = objectFactory.createQueryCriteria(DirectFilingCriteria.class);
        criteria.setApplicantId(employee.getId());
        criteria.setDirectFiling(true);
        criteria.addDESC("id");
        criteria.setStart(safePage * safeSize);
        criteria.setLimit(safeSize);

        List<FilingDto> items = new ArrayList<>();
        for (ReimbursementOrder order : criteria.list()) {
            items.add(toDto(order, false));
        }
        return Map.of("items", items, "total", criteria.count(), "page", safePage, "size", safeSize);
    }

    // 表单前置信息：收款账户取自员工主数据（只读），费用归属来自外部成本中心，公司抬头供提交门禁提示。
    @GetMapping("/options")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional(readOnly = true)
    public OptionsDto options() {
        Employee employee = currentEmployee.require();
        EmployeeReceivingAccount account = profilePort.receivingAccountOf(employee.getEmployeeId());
        List<CostCenterOption> costCenters = new ArrayList<>();
        for (CostCenter costCenter : costCenterCatalog.costCentersOf(employee.getEmployeeId())) {
            costCenters.add(new CostCenterOption(costCenter.getCode(), costCenter.getName()));
        }
        CompanyRegistration company = companyDAO.currentCompany();
        return new OptionsDto(employee.getEmployeeId(), employee.getName(),
                account == null ? null : account.getAccountNo(),
                account == null ? null : account.getAccountName(),
                costCenters,
                company == null ? null : company.getFullName(),
                company == null ? null : company.getTaxpayerNo());
    }

    @PostMapping
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public FilingDto create(@RequestBody MaterialRequest req) {
        Employee employee = currentEmployee.require();
        String purpose = trim(req.purpose());
        String costCenter = trim(req.costCenter());
        requireMaterial(purpose, costCenter);
        return toDto(reimbursementService.createDirectFiling(employee, purpose, costCenter), true);
    }

    @GetMapping("/{id}")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional(readOnly = true)
    public FilingDto detail(@PathVariable long id) {
        return toDto(requireOwn(id, currentEmployee.require()), true);
    }

    // 保存草稿（V1）：整单替换事由、归属与明细；收款资料由服务层按主数据重新取得，员工不可编辑。
    @PutMapping("/{id}")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public FilingDto save(@PathVariable long id, @RequestBody SaveRequest req) {
        Employee employee = currentEmployee.require();
        ReimbursementOrder order = requireOwn(id, employee);
        requireDraft(order);
        String purpose = trim(req.purpose());
        String costCenter = trim(req.costCenter());
        requireMaterial(purpose, costCenter);

        reimbursementService.editDirectFiling(employee, order, purpose, costCenter);
        for (ReimbursementLine line : new ArrayList<>(order.getLines())) {
            reimbursementService.removeDirectLine(employee, order, line);
        }
        for (LineRequest lineReq : req.lines() == null ? List.<LineRequest>of() : req.lines()) {
            ExpenseEntry entry = requireEntry(lineReq.entryId());
            Money amount = lineReq.reimburseAmount() == null ? copyMoney(entry.getAmount())
                    : money(lineReq.reimburseAmount());
            reimbursementService.addDirectLine(employee, order, entry, invoicesOf(lineReq.invoiceIds()), amount);
        }
        return toDto(order, true);
    }

    // 一次提交（步骤 4–6）：门禁先于申请建立；申请生效、开户与报销单提交同成败。
    @PostMapping("/{id}/submit")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public FilingDto submit(@PathVariable long id) {
        Employee employee = currentEmployee.require();
        ReimbursementOrder order = requireOwn(id, employee);
        requireDraft(order);
        CompanyRegistration company = companyDAO.currentCompany();
        if (company == null) {
            throw ApiRejection.badRequest("COMPANY_NOT_CONFIGURED",
                    "公司登记资料未配置，不能提交（缺少公司全称或纳税人识别号）");
        }
        reimbursementService.submitDirectFiling(employee, order, company.getFullName(),
                company.getTaxpayerNo(), new Date());
        return toDto(order, true);
    }

    // 作废草稿（V2）：释放全部占用并留痕；已提交过的填报不能作废，继续报销须另起新填报。
    @PostMapping("/{id}/abandon")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public FilingDto abandon(@PathVariable long id, @RequestBody AbandonRequest req) {
        Employee employee = currentEmployee.require();
        ReimbursementOrder order = requireOwn(id, employee);
        requireDraft(order);
        reimbursementService.abandonDirectFiling(employee, order, trim(req.reason()));
        return toDto(order, true);
    }

    private ReimbursementOrder requireOwn(long id, Employee employee) {
        ReimbursementOrder order = orderDAO.findById(id);
        if (order == null || !Boolean.TRUE.equals(order.getDirectFiling())
                || order.getApplicant() == null
                || !Objects.equals(order.getApplicant().getId(), employee.getId())
                || !EMPLOYEE_SOURCE.equals(order.getApplicant().getSource())) {
            throw ApiRejection.notFound("FILING_NOT_FOUND", "直报填报不存在");
        }
        return order;
    }

    private void requireDraft(ReimbursementOrder order) {
        if (!Boolean.TRUE.equals(order.isDraft())) {
            throw ApiRejection.badRequest("FILING_NOT_DRAFT", "只有草稿可修改、提交或作废");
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

    private FilingDto toDto(ReimbursementOrder order, boolean withLines) {
        BigDecimal total = BigDecimal.ZERO;
        List<LineDto> lines = new ArrayList<>();
        for (ReimbursementLine line : order.getLines()) {
            total = total.add(line.getReimburseAmount().getAmount());
            if (withLines) {
                lines.add(toDto(line));
            }
        }
        String status = statusOf(order);
        return new FilingDto(order.getId(), order.getPurpose(), order.getCostCenter(),
                order.getCostCenterName(), status, statusLabel(status), order.getRoundNo(),
                order.getCurrency(), order.getReceivingAccountNo(), order.getReceivingAccountName(),
                total, order.getLines().size(),
                order.getSubmittedAt(), order.getEffectiveAt(),
                order.getRejectedBy(), order.getRejectedAt(), order.getRejectReason(),
                order.getAbandonedBy(), order.getAbandonedAt(), order.getAbandonReason(),
                order.getSourceApplication() == null ? null : order.getSourceApplication().getId(),
                lines);
    }

    private LineDto toDto(ReimbursementLine line) {
        List<InvoiceRefDto> invoices = new ArrayList<>();
        for (LineInvoice claimed : line.getClaimedInvoices()) {
            Invoice invoice = claimed.getInvoice();
            invoices.add(new InvoiceRefDto(invoice.getId(), invoice.getInvoiceNo(), invoice.getInvoiceCode(),
                    invoice.getFaceAmount(), invoice.getFaceCurrency()));
        }
        invoices.sort(Comparator.comparing(InvoiceRefDto::id));
        ExpenseEntry entry = line.getExpenseEntry();
        return new LineDto(line.getId(), entry.getId(), entry.getOccurredAt(),
                entry.getAmount().getAmount(), entry.getAmount().getCurrency(),
                entry.getScene(), entry.getExpenseType(), entry.getPaymentMethod(),
                line.getReimburseAmount().getAmount(), invoices);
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

    private void requireMaterial(String purpose, String costCenter) {
        if (purpose.isEmpty()) {
            throw ApiRejection.badRequest("PURPOSE_REQUIRED", "请输入公务事由");
        }
        if (costCenter.isEmpty()) {
            throw ApiRejection.badRequest("COST_CENTER_REQUIRED", "请选择费用归属");
        }
    }

    private String trim(String value) {
        return value == null ? "" : value.trim();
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
