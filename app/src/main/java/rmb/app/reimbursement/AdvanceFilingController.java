package rmb.app.reimbursement;

import java.math.BigDecimal;
import java.util.ArrayList;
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
import rmb.domain.authorder.AdvanceApplicationForm;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationCategory;
import rmb.domain.authorder.ExpenseApplicationCriteria;
import rmb.domain.authorder.ExpenseApplicationDAO;
import rmb.domain.evidence.CompanyRegistration;
import rmb.domain.evidence.CompanyRegistrationDAO;
import rmb.domain.evidence.Invoice;
import rmb.domain.evidence.InvoiceDAO;
import rmb.domain.expenseaccount.ExpenseCurrentAccount;
import rmb.domain.expenseaccount.ExpenseCurrentAccountDAO;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.DirectFilingCriteria;
import rmb.domain.reimbursement.ExpenseEntry;
import rmb.domain.reimbursement.ExpenseEntryDAO;
import rmb.domain.reimbursement.ReimbursementLine;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.ReimbursementOrderDAO;
import rmb.domain.reimbursement.integration.ReimbursementService;

// 备用金填报（步骤 10，UC-02-02 步骤 1–4、V2、V11、V16）：引用已放款备用金申请整单填报消费与票据明细。
// 事由、费用归属与收款账户沿生效方案定格不可改；申请与往来账户已随放款成立，提交只做受理门禁并启动报销审批。
// 本人办理，非本人或非备用金报销按不存在处理。一份备用金申请可分多张报销单（§7 关联资格）。
@RestController
@RequestMapping("/api/reimbursement/advance-filings")
public class AdvanceFilingController {

    private static final int MAX_PAGE_SIZE = 100;

    private static final String EMPLOYEE_SOURCE = "rmb.domain.organization.Employee";

    private static final String APPLICATION_SOURCE = "rmb.domain.authorder.ExpenseApplication";

    private static final String CURRENCY = "CNY";

    public record CreateRequest(Long applicationId) {
    }

    public record AbandonRequest(String reason) {
    }

    public record LineRequest(Long entryId, List<Long> invoiceIds, BigDecimal reimburseAmount) {
    }

    // 整单保存只替换明细；事由、归属与收款账户沿申请定格，不接受编辑。
    public record SaveRequest(List<LineRequest> lines) {
    }

    // 可关联的备用金申请：已放款且未经济结清，余额供页面提示分次报销。
    public record ApplicationOption(Long id, String purpose, String costCenter, String costCenterName,
            BigDecimal amount, String currency, String receivingAccountNo, String receivingAccountName,
            BigDecimal balance) {
    }

    public record OptionsDto(String employeeId, String employeeName,
            String companyName, String companyTaxpayerNo, List<ApplicationOption> applications) {
    }

    @Autowired
    private ReimbursementService reimbursementService;

    @Autowired
    private FilingView filingView;

    @Autowired
    private ReimbursementOrderDAO orderDAO;

    @Autowired
    private ExpenseEntryDAO entryDAO;

    @Autowired
    private InvoiceDAO invoiceDAO;

    @Autowired
    private CompanyRegistrationDAO companyDAO;

    @Autowired
    private ExpenseApplicationDAO applicationDAO;

    @Autowired
    private ExpenseCurrentAccountDAO accountDAO;

    @Autowired
    private CurrentEmployee currentEmployee;

    @Autowired
    private IObjectFactory objectFactory;

    @GetMapping
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_ADVANCE)
    @Transactional(readOnly = true)
    public Map<String, Object> list(@RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        Employee employee = currentEmployee.require();
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);

        DirectFilingCriteria criteria = objectFactory.createQueryCriteria(DirectFilingCriteria.class);
        criteria.setApplicantId(employee.getId());
        criteria.setDirectFiling(false);
        criteria.addDESC("id");
        criteria.setStart(safePage * safeSize);
        criteria.setLimit(safeSize);

        List<FilingView.FilingDto> items = new ArrayList<>();
        for (ReimbursementOrder order : criteria.list()) {
            items.add(filingView.toDto(order, false));
        }
        return Map.of("items", items, "total", criteria.count(), "page", safePage, "size", safeSize);
    }

    // 表单前置信息：公司抬头供提交门禁提示；可关联申请限本人已放款且未经济结清的备用金申请。
    @GetMapping("/options")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_ADVANCE)
    @Transactional(readOnly = true)
    public OptionsDto options() {
        Employee employee = currentEmployee.require();
        CompanyRegistration company = companyDAO.currentCompany();

        ExpenseApplicationCriteria criteria = objectFactory.createQueryCriteria(ExpenseApplicationCriteria.class);
        criteria.setApplicantId(employee.getId());
        criteria.setCategory(ExpenseApplicationCategory.advance);
        criteria.addDESC("id");

        List<ApplicationOption> applications = new ArrayList<>();
        for (ExpenseApplication application : criteria.list()) {
            ApplicationProposal proposal = application.getEffectiveProposal();
            AdvanceApplicationForm form = proposal == null ? null : proposal.getAdvanceForm();
            if (form == null || !Boolean.TRUE.equals(form.isDisbursed())
                    || Boolean.TRUE.equals(form.isEconomicallySettled())) {
                continue;
            }
            ExpenseCurrentAccount account = accountDAO.findByApplication(application.getId(), APPLICATION_SOURCE);
            applications.add(new ApplicationOption(application.getId(), proposal.getPurpose(),
                    proposal.getCostCenter(), proposal.getCostCenterName(),
                    form.getAmount() == null ? null : form.getAmount().getAmount(),
                    form.getAmount() == null ? null : form.getAmount().getCurrency(),
                    form.getReceivingAccount() == null ? null : form.getReceivingAccount().getAccountNo(),
                    form.getReceivingAccount() == null ? null : form.getReceivingAccount().getAccountName(),
                    account == null || account.getBalance() == null ? null : account.getBalance().getAmount()));
        }
        return new OptionsDto(employee.getEmployeeId(), employee.getName(),
                company == null ? null : company.getFullName(),
                company == null ? null : company.getTaxpayerNo(), applications);
    }

    // 新建草稿（步骤 1）：引用已放款备用金申请，币种与费用归属沿生效方案定格。
    @PostMapping
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_ADVANCE)
    @Transactional
    public FilingView.FilingDto create(@RequestBody CreateRequest req) {
        Employee employee = currentEmployee.require();
        ExpenseApplication application = requireOwnApplication(req.applicationId(), employee);
        return filingView.toDto(reimbursementService.createOrder(employee, application), true);
    }

    @GetMapping("/{id}")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_ADVANCE)
    @Transactional(readOnly = true)
    public FilingView.FilingDto detail(@PathVariable long id) {
        return filingView.toDto(requireOwn(id, currentEmployee.require()), true);
    }

    // 保存草稿（步骤 2–3、V16）：整单替换明细；事由与归属沿申请定格，收款资料不可编辑。
    @PutMapping("/{id}")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_ADVANCE)
    @Transactional
    public FilingView.FilingDto save(@PathVariable long id, @RequestBody SaveRequest req) {
        Employee employee = currentEmployee.require();
        ReimbursementOrder order = requireOwn(id, employee);
        requireDraft(order);
        for (ReimbursementLine line : new ArrayList<>(order.getLines())) {
            order.removeLine(employee, line);
        }
        for (LineRequest lineReq : req.lines() == null ? List.<LineRequest>of() : req.lines()) {
            ExpenseEntry entry = requireEntry(lineReq.entryId());
            Money amount = lineReq.reimburseAmount() == null ? copyMoney(entry.getAmount())
                    : money(lineReq.reimburseAmount());
            order.addLine(employee, entry, invoicesOf(lineReq.invoiceIds()), amount);
        }
        return filingView.toDto(order, true);
    }

    // 提交（步骤 4）：门禁直读已冻结材料；申请与往来账户已随放款成立，不另建申请、不开户。
    @PostMapping("/{id}/submit")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_ADVANCE)
    @Transactional
    public FilingView.FilingDto submit(@PathVariable long id) {
        Employee employee = currentEmployee.require();
        ReimbursementOrder order = requireOwn(id, employee);
        requireDraft(order);
        CompanyRegistration company = companyDAO.currentCompany();
        if (company == null) {
            throw ApiRejection.badRequest("COMPANY_NOT_CONFIGURED",
                    "公司登记资料未配置，不能提交（缺少公司全称或纳税人识别号）");
        }
        reimbursementService.submitAdvanceFiling(employee, order, company.getFullName(),
                company.getTaxpayerNo(), new Date());
        return filingView.toDto(order, true);
    }

    // 作废草稿（V2）：释放全部征召占用并留痕；原备用金申请与借款往来不受影响。
    @PostMapping("/{id}/abandon")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_ADVANCE)
    @Transactional
    public FilingView.FilingDto abandon(@PathVariable long id, @RequestBody AbandonRequest req) {
        Employee employee = currentEmployee.require();
        ReimbursementOrder order = requireOwn(id, employee);
        requireDraft(order);
        order.abandonBy(employee, trim(req.reason()));
        return filingView.toDto(order, true);
    }

    private ReimbursementOrder requireOwn(long id, Employee employee) {
        ReimbursementOrder order = orderDAO.findById(id);
        if (order == null || Boolean.TRUE.equals(order.getDirectFiling())
                || order.getApplicant() == null
                || !Objects.equals(order.getApplicant().getId(), employee.getId())
                || !EMPLOYEE_SOURCE.equals(order.getApplicant().getSource())) {
            throw ApiRejection.notFound("FILING_NOT_FOUND", "备用金填报不存在");
        }
        return order;
    }

    private ExpenseApplication requireOwnApplication(Long applicationId, Employee employee) {
        ExpenseApplication application = applicationId == null ? null : applicationDAO.findById(applicationId);
        if (application == null || application.getCategory() != ExpenseApplicationCategory.advance
                || application.getApplicant() == null
                || !Objects.equals(application.getApplicant().getId(), employee.getId())
                || !EMPLOYEE_SOURCE.equals(application.getApplicant().getSource())) {
            throw ApiRejection.notFound("APPLICATION_NOT_FOUND", "备用金申请不存在");
        }
        return application;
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