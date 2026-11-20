package rmb.app.authorder;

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

import com.uniquesoft.gwt.shared.validation.ValidationException;

import edu.fudan.langlab.domain.security.User;
import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.common.ApiRejection;
import rmb.domain.Money;
import rmb.domain.authorder.AdvanceApplicationForm;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.domain.authorder.ExpenseApplicationApprovalService;
import rmb.domain.authorder.ExpenseApplicationCategory;
import rmb.domain.authorder.ExpenseApplicationCriteria;
import rmb.domain.authorder.ExpenseApplicationDAO;
import rmb.domain.authorder.integration.ExpenseApplicationService;
import rmb.domain.authorder.port.EmployeeProfilePort;
import rmb.domain.authorder.port.EmployeeReceivingAccount;
import rmb.domain.authorder.port.QuotaLimits;
import rmb.domain.authorder.port.QuotaPolicyPort;
import rmb.domain.organization.CostCenter;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeUser;
import rmb.domain.organization.ICostCenterCatalog;

// 备用金申请（步骤 5，UC-01-01 步骤 1–3、V1、V2、V3、V5、V7、V10）：
// 本人保存草稿、整体修改、提交进入审批、驳回后修订、作废草稿与列表查询。
// 受理、额度与预算门禁、提交即建审批流程归 ExpenseApplicationService 与备用金形式；
// 本控制器只做会话员工解析、入参前置校验与 DTO 投影。非本人申请一律按「不存在」处理（REV-EXP-13）。
@RestController
@RequestMapping("/api/authorder/advance-applications")
public class AdvanceApplicationController {

    private static final int MAX_PAGE_SIZE = 100;

    // 申请人 ref 的来源类型；本期 ApplicantRef 只有员工一个绑定
    private static final String EMPLOYEE_SOURCE = "rmb.domain.organization.Employee";

    // 币种政策：本期只受理人民币（裁决 2026-11-14-currency-policy）
    private static final String CURRENCY = "CNY";

    public record MaterialRequest(String purpose, String costCenter, BigDecimal amount) {
    }

    public record AbandonRequest(String reason) {
    }

    // 列表与详情共用：状态取备用金形式生命周期码，审批结论单列（驳回后修订期间仍可回看上一轮结论）
    public record AdvanceApplicationDto(Long id, String purpose, String costCenter, String costCenterName,
            BigDecimal amount, String currency, String status, String statusLabel,
            String receivingAccountNo, String receivingAccountName,
            Date draftedAt, Date submittedAt, Date effectiveAt,
            Long approvalId, String approvalOutcome) {
    }

    public record CostCenterOption(String code, String name) {
    }

    // 表单前置信息：收款账户来自员工档案（UC-11-01），费用归属候选来自外部成本中心系统（REV-ORG-05），
    // 单笔与未核销上限来自费控外部系统，仅用于提示，提交门禁仍由备用金形式校验
    public record OptionsDto(String employeeId, String employeeName,
            String receivingAccountNo, String receivingAccountName, List<CostCenterOption> costCenters,
            BigDecimal singleLimit, Integer outstandingCountLimit, BigDecimal outstandingAmountLimit) {
    }

    @Autowired
    private ExpenseApplicationService applicationService;

    @Autowired
    private ExpenseApplicationDAO applicationDAO;

    @Autowired
    private ExpenseApplicationApprovalService approvalService;

    @Autowired
    private EmployeeProfilePort profilePort;

    @Autowired
    private ICostCenterCatalog costCenterCatalog;

    @Autowired
    private QuotaPolicyPort quotaPolicyPort;

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private IObjectFactory objectFactory;

    @GetMapping
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional(readOnly = true)
    public Map<String, Object> list(@RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        Employee employee = currentEmployee();
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);

        ExpenseApplicationCriteria criteria = objectFactory.createQueryCriteria(ExpenseApplicationCriteria.class);
        criteria.setApplicantId(employee.getId());
        criteria.setCategory(ExpenseApplicationCategory.advance);
        criteria.addDESC("id");
        criteria.setStart(safePage * safeSize);
        criteria.setLimit(safeSize);

        List<AdvanceApplicationDto> items = new ArrayList<>();
        for (ExpenseApplication application : criteria.list()) {
            items.add(toDto(application));
        }
        return Map.of("items", items, "total", criteria.count(), "page", safePage, "size", safeSize);
    }

    // 表单前置信息：本人员工档案、费用归属候选与额度上限，供页面打开表单时取用
    @GetMapping("/options")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional(readOnly = true)
    public OptionsDto options() {
        Employee employee = currentEmployee();
        EmployeeReceivingAccount account = profilePort.receivingAccountOf(employee.getEmployeeId());
        List<CostCenterOption> costCenters = new ArrayList<>();
        for (CostCenter costCenter : costCenterCatalog.costCentersOf(employee.getEmployeeId())) {
            costCenters.add(new CostCenterOption(costCenter.getCode(), costCenter.getName()));
        }
        QuotaLimits limits = limitsOf(employee.getEmployeeId());
        return new OptionsDto(employee.getEmployeeId(), employee.getName(),
                account == null ? null : account.getAccountNo(),
                account == null ? null : account.getAccountName(),
                costCenters,
                limits == null ? null : limits.getSingleLimit(),
                limits == null ? null : limits.getOutstandingCountLimit(),
                limits == null ? null : limits.getOutstandingAmountLimit());
    }

    // 新建草稿：步骤 1–2，事由、费用归属与金额必填，收款账户由员工档案快照取得（V7）
    @PostMapping
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional
    public AdvanceApplicationDto create(@RequestBody MaterialRequest req) {
        Employee employee = currentEmployee();
        String purpose = trim(req.purpose());
        String costCenter = trim(req.costCenter());
        requireMaterial(purpose, costCenter, req.amount());
        return toDto(applicationService.createAdvanceApplication(employee, employee, purpose, costCenter,
                money(req.amount())));
    }

    @GetMapping("/{id}")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional(readOnly = true)
    public AdvanceApplicationDto detail(@PathVariable long id) {
        return toDto(requireOwn(id, currentEmployee()));
    }

    // 修改草稿：整单替换当前方案内容，方案身份保持不变（V1）
    @PutMapping("/{id}")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional
    public AdvanceApplicationDto update(@PathVariable long id, @RequestBody MaterialRequest req) {
        Employee employee = currentEmployee();
        ExpenseApplication application = requireOwn(id, employee);
        String purpose = trim(req.purpose());
        String costCenter = trim(req.costCenter());
        requireMaterial(purpose, costCenter, req.amount());
        applicationService.editAdvanceDraft(employee, application, purpose, costCenter, money(req.amount()));
        return toDto(application);
    }

    // 提交受理：额度与预算门禁通过后冻结方案，并同步建立审批流程与待办（步骤 3–4、V5、V7）
    @PostMapping("/{id}/submit")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional
    public AdvanceApplicationDto submit(@PathVariable long id) {
        Employee employee = currentEmployee();
        ExpenseApplication application = requireOwn(id, employee);
        applicationService.submit(employee, application, new Date());
        return toDto(application);
    }

    // 驳回后修订：复制业务内容建立新方案与新技术形式，旧方案与旧流程保留（V3）
    @PostMapping("/{id}/revise")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional
    public AdvanceApplicationDto revise(@PathVariable long id, @RequestBody MaterialRequest req) {
        Employee employee = currentEmployee();
        ExpenseApplication application = requireOwn(id, employee);
        String purpose = trim(req.purpose());
        String costCenter = trim(req.costCenter());
        requireMaterial(purpose, costCenter, req.amount());
        applicationService.reviseAdvance(employee, application, purpose, costCenter, money(req.amount()));
        return toDto(application);
    }

    // 作废草稿：留痕放弃申请，留痕不可再提交，另起新申请（V2）
    @PostMapping("/{id}/abandon")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional
    public AdvanceApplicationDto abandon(@PathVariable long id, @RequestBody AbandonRequest req) {
        Employee employee = currentEmployee();
        ExpenseApplication application = requireOwn(id, employee);
        applicationService.abandonAdvanceDraft(employee, application, trim(req.reason()));
        return toDto(application);
    }

    // 会话流程身份桥：未绑定 EmployeeUser 的账号可登录但不能申请（REV-AC-07）
    private Employee currentEmployee() {
        User user = systemUserService.getCurrentUser();
        if (!(user instanceof EmployeeUser employeeUser) || employeeUser.getEmployee() == null) {
            throw ApiRejection.forbidden("EMPLOYEE_IDENTITY_REQUIRED",
                    "当前账号未绑定员工流程身份，不能申请备用金");
        }
        return employeeUser.getEmployee();
    }

    // 非本人或非备用金类别的申请按不存在处理：不暴露他人在办单据的存在性
    private ExpenseApplication requireOwn(long id, Employee employee) {
        ExpenseApplication application = applicationDAO.findById(id);
        if (application == null || application.getCategory() != ExpenseApplicationCategory.advance
                || application.getApplicant() == null
                || !Objects.equals(application.getApplicant().getId(), employee.getId())
                || !EMPLOYEE_SOURCE.equals(application.getApplicant().getSource())) {
            throw ApiRejection.notFound("APPLICATION_NOT_FOUND", "费用申请不存在");
        }
        return application;
    }

    private void requireMaterial(String purpose, String costCenter, BigDecimal amount) {
        if (purpose.isEmpty()) {
            throw ApiRejection.badRequest("PURPOSE_REQUIRED", "请输入公务事由");
        }
        if (costCenter.isEmpty()) {
            throw ApiRejection.badRequest("COST_CENTER_REQUIRED", "请选择费用归属");
        }
        if (amount == null || amount.signum() <= 0) {
            throw ApiRejection.badRequest("AMOUNT_REQUIRED", "请输入大于零的申请金额");
        }
    }

    // 额度规则缺失时不阻断表单前置信息（提交门禁由备用金形式校验并给出领域文案）
    private QuotaLimits limitsOf(String employeeId) {
        try {
            return quotaPolicyPort.limitsOf(employeeId, CURRENCY);
        } catch (ValidationException e) {
            return null;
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

    private AdvanceApplicationDto toDto(ExpenseApplication application) {
        ApplicationProposal proposal = application.getCurrentProposal();
        AdvanceApplicationForm form = proposal == null ? null : proposal.getAdvanceForm();
        ExpenseApplicationApproval approval = form == null ? null : approvalService.approvalOf(form);
        return new AdvanceApplicationDto(
                application.getId(),
                proposal == null ? null : proposal.getPurpose(),
                proposal == null ? null : proposal.getCostCenter(),
                proposal == null ? null : proposal.getCostCenterName(),
                form == null || form.getAmount() == null ? null : form.getAmount().getAmount(),
                form == null || form.getAmount() == null ? null : form.getAmount().getCurrency(),
                statusOf(application, form),
                statusLabelOf(application, form),
                form == null || form.getReceivingAccount() == null ? null : form.getReceivingAccount().getAccountNo(),
                form == null || form.getReceivingAccount() == null ? null : form.getReceivingAccount().getAccountName(),
                proposal == null ? null : proposal.getDraftedAt(),
                proposal == null ? null : proposal.getSubmittedAt(),
                application.getEffectiveAt(),
                approval == null ? null : approval.getId(),
                approval == null ? null : approval.getOutcome());
    }

    // 状态码取备用金形式生命周期；申请已作废时以作废终态优先（形式已不可再操作）
    private String statusOf(ExpenseApplication application, AdvanceApplicationForm form) {
        if (application.getAbandonedAt() != null) {
            return "abandoned";
        }
        if (form == null) {
            return "draft";
        }
        if (Boolean.TRUE.equals(form.isDraft())) {
            return "draft";
        }
        if (Boolean.TRUE.equals(form.isPending())) {
            return "pending";
        }
        if (Boolean.TRUE.equals(form.isRejected())) {
            return "rejected";
        }
        if (Boolean.TRUE.equals(form.isAwaitingFund())) {
            return "awaitingFund";
        }
        if (Boolean.TRUE.equals(form.isDisbursed())) {
            return "disbursed";
        }
        if (Boolean.TRUE.equals(form.isEconomicallySettled())) {
            return "settled";
        }
        return "abandoned";
    }

    private String statusLabelOf(ExpenseApplication application, AdvanceApplicationForm form) {
        return switch (statusOf(application, form)) {
            case "draft" -> "草稿";
            case "pending" -> "待审批";
            case "rejected" -> "已驳回";
            case "awaitingFund" -> "已生效 / 待放款";
            case "disbursed" -> "已放款";
            case "settled" -> "经济结清";
            default -> "已作废";
        };
    }
}
