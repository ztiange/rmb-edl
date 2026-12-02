package rmb.app.authorder;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.langlab.domain.security.User;
import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.common.ApiRejection;
import rmb.app.core.workflow.TaskCenter;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.authorder.AdvanceApplicationForm;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationCategory;
import rmb.domain.authorder.ExpenseApplicationCriteria;
import rmb.domain.authorder.integration.AdvanceSettlementService;
import rmb.domain.expenseaccount.ExpenseCurrentAccount;
import rmb.domain.expenseaccount.ExpenseCurrentAccountDAO;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeUser;
import rmb.domain.reimbursement.integration.ReimbursementService;

// 备用金结清（步骤 12，UC-01-03 主流程与 V1、V2、V3）：
// 余额方向决定入口——员工欠公司由员工或财务发起退款，公司欠员工等待报销认账转入的补付，
// 零余额由认账流程直接平账。退款安排由本人执行确认（登记「已办理」）；补付执行确认与流水核对仍归资金执行页面。
// 本人入口受 settleAdvance 约束，跨员工列表与代发起另需 settleAdvanceAny（职责不代授权）。
@RestController
@RequestMapping("/api/authorder/advance-settlements")
public class AdvanceSettlementController {

    public record AdvanceSettlementDto(Long applicationId, String applicantEmployeeId, String applicantName,
            String purpose, String costCenter, String costCenterName,
            BigDecimal amount, String currency,
            BigDecimal balance, String direction, String directionLabel,
            String status, String statusLabel,
            String receivingAccountNo, String receivingAccountName,
            Long refundArrangementId, BigDecimal refundAmount,
            String refundStatus, String refundStatusLabel,
            String refundDeclaredBy, Date refundDeclaredAt,
            Long supplementArrangementId, BigDecimal supplementAmount,
            String supplementStatus, String supplementStatusLabel,
            boolean owner, boolean canInitiateRefund, boolean canDeclareRefund) {
    }

    // 退款办理指引：公司收款资料来自部署配置（本期无公司账户登记用例，REV-EXP-43）。
    public record SettlementOptionsDto(String companyName, String companyAccountNo, String currency, String note) {
    }

    // 借款人的退款待办（UC-01-03 步骤 4–5、REV-EXP-56）：金额与收付指引取该申请的退款安排，不另存一份。
    public record AdvanceRefundTaskDto(Long taskId, Long applicationId,
            String applicantEmployeeId, String applicantName,
            String purpose, String costCenter, String costCenterName,
            BigDecimal amount, String currency,
            String companyName, String companyAccountNo,
            Date requestedAt) {
    }

    @Autowired
    private AdvanceSettlementService settlementService;

    @Autowired
    private ReimbursementService reimbursementService;

    @Autowired
    private ExpenseCurrentAccountDAO accountDAO;

    @Autowired
    private FundArrangementDAO arrangementDAO;

    @Autowired
    private AccountDAO accessAccountDAO;

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private TaskCenter taskCenter;

    @Value("${app.evidence.company-name:}")
    private String companyName;

    @Value("${app.fund.company-accounts:}")
    private String companyAccountsConfig;

    // 结清清单：持有 settleAdvanceAny 者看全部借款，否则只看本人；已放款与已结清均可回看
    @GetMapping
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.SETTLE_ADVANCE)
    @Transactional(readOnly = true)
    public Map<String, Object> list() {
        Employee employee = currentEmployee();
        boolean all = canSettleAny();
        ExpenseApplicationCriteria criteria = objectFactory.createQueryCriteria(ExpenseApplicationCriteria.class);
        criteria.setCategory(ExpenseApplicationCategory.advance);
        if (!all) {
            criteria.setApplicantId(employee.getId());
        }
        criteria.addDESC("id");
        List<AdvanceSettlementDto> items = new ArrayList<>();
        for (ExpenseApplication application : criteria.list()) {
            AdvanceApplicationForm form = formOf(application);
            if (form == null || !isSettleable(form)) {
                continue;
            }
            items.add(toDto(application, form, employee));
        }
        return Map.of("items", items, "total", items.size());
    }

    // 退款指引与发起共用公司收款资料；补付由报销认账转入，不经本页发起
    @GetMapping("/options")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.SETTLE_ADVANCE)
    @Transactional(readOnly = true)
    public SettlementOptionsDto options() {
        return new SettlementOptionsDto(blankToNull(companyName), firstCompanyAccount(),
                "CNY", "请在网银向公司账户转入欠款，附言注明姓名与备用金事由");
    }

    // 本人名下的退款待办（统一待办页取数）：任务表为准，已结束的任务不出现（REV-EXP-53）。
    // 退款安排金额与公司收款资料随条目给出，借款人不必先到结清页找金额。
    @GetMapping("/refund-tasks")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.SETTLE_ADVANCE)
    @Transactional(readOnly = true)
    public Map<String, Object> refundTasks() {
        currentEmployee();
        List<AdvanceRefundTaskDto> items = new ArrayList<>();
        for (TaskCenter.EntityTask<ExpenseApplication> task : taskCenter.myRefundSettlements()) {
            ExpenseApplication application = task.target();
            AdvanceApplicationForm form = formOf(application);
            if (form == null || !isSettleable(form)) {
                continue;
            }
            FundArrangement refund = arrangementDAO.findRefundBySource(application.getId(), sourceOf(application));
            if (refund == null || !Boolean.TRUE.equals(refund.isPending())) {
                continue;
            }
            ApplicationProposal proposal = application.getEffectiveProposal();
            items.add(new AdvanceRefundTaskDto(
                    task.task().getId(),
                    application.getId(),
                    applicantEmployeeIdOf(application),
                    application.getApplicant() == null ? null : application.getApplicant().getName(),
                    proposal == null ? null : proposal.getPurpose(),
                    proposal == null ? null : proposal.getCostCenter(),
                    proposal == null ? null : proposal.getCostCenterName(),
                    refund.getAmount() == null ? null : refund.getAmount().getAmount(),
                    refund.getAmount() == null ? null : refund.getAmount().getCurrency(),
                    blankToNull(companyName),
                    firstCompanyAccount(),
                    task.task().getGenDate()));
        }
        return Map.of("items", items, "total", items.size());
    }

    // 步骤 1–3：按实际往来余额发起退款结清；金额由领域按余额生成，页面不传金额。
    // 结清发起时先自动作废空白活动草稿（REV-EXP-55），有材料的草稿仍按待评审口径处理。
    // 退款安排成立即为借款员工建立退款待办（REV-EXP-56）。
    @PostMapping("/{applicationId}/refund")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.SETTLE_ADVANCE)
    @Transactional
    public AdvanceSettlementDto initiateRefund(@PathVariable long applicationId) {
        Employee employee = currentEmployee();
        ExpenseApplication application = requireApplication(applicationId, employee);
        AdvanceApplicationForm form = formOf(application);
        FundArrangement existing = arrangementDAO.findRefundBySource(application.getId(), sourceOf(application));
        if (existing != null) {
            throw ApiRejection.badRequest("REFUND_ARRANGEMENT_EXISTS", "该申请已有退款安排，请完成声明与匹配后再发起");
        }
        reimbursementService.abandonEmptyDraftOf(application);
        settlementService.initiateRefund(application);
        return toDto(application, form, employee);
    }

    // 步骤 5：退款办理由借款员工本人声明「已办理」；财务可代发起但不代声明。
    // 声明经领域入口同时结束借款人的退款待办（REV-EXP-56），随后安排转入待匹配。
    @PostMapping("/{applicationId}/declare")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.SETTLE_ADVANCE)
    @Transactional
    public AdvanceSettlementDto declare(@PathVariable long applicationId) {
        Employee employee = currentEmployee();
        ExpenseApplication application = requireApplication(applicationId, employee);
        if (!isOwner(application, employee)) {
            throw ApiRejection.forbidden("REFUND_DECLARATION_BY_OWNER_ONLY", "退款办理声明须由借款员工本人办理");
        }
        FundArrangement arrangement = arrangementDAO.findRefundBySource(application.getId(), sourceOf(application));
        if (arrangement == null) {
            throw ApiRejection.badRequest("REFUND_ARRANGEMENT_NOT_FOUND", "尚未发起退款结清，不能声明已办理");
        }
        if (!Boolean.TRUE.equals(arrangement.isPending())) {
            throw ApiRejection.badRequest("REFUND_ARRANGEMENT_DECLARED", "退款安排已声明或已匹配，不能重复声明");
        }
        settlementService.declareRefund(application, employee.getName(), new Date());
        return toDto(application, formOf(application), employee);
    }

    private Employee currentEmployee() {
        User user = systemUserService.getCurrentUser();
        if (!(user instanceof EmployeeUser employeeUser) || employeeUser.getEmployee() == null) {
            throw ApiRejection.forbidden("EMPLOYEE_IDENTITY_REQUIRED",
                    "当前账号未绑定员工流程身份，不能办理备用金结清");
        }
        return employeeUser.getEmployee();
    }

    private boolean canSettleAny() {
        return Boolean.TRUE.equals(accessAccountDAO.isAllowed(systemUserService.currentAccountId(),
                Permissions.AUTHORDER, Permissions.SETTLE_ADVANCE_ANY));
    }

    // 非本人且无代发起权限按不存在处理：不暴露他人借款的存在性
    private ExpenseApplication requireApplication(long applicationId, Employee employee) {
        ExpenseApplication application = objectFactory.get(ExpenseApplication.class, applicationId);
        if (application == null || application.getCategory() != ExpenseApplicationCategory.advance
                || (formOf(application) == null)) {
            throw ApiRejection.notFound("APPLICATION_NOT_FOUND", "备用金申请不存在");
        }
        if (!isOwner(application, employee) && !canSettleAny()) {
            throw ApiRejection.notFound("APPLICATION_NOT_FOUND", "备用金申请不存在");
        }
        return application;
    }

    private boolean isOwner(ExpenseApplication application, Employee employee) {
        return application.getApplicant() != null
                && Objects.equals(application.getApplicant().getId(), employee.getId())
                && "rmb.domain.organization.Employee".equals(application.getApplicant().getSource());
    }

    // 申请人 ref 存的是员工档案主键而非工号；页面展示与核对须用工号
    private String applicantEmployeeIdOf(ExpenseApplication application) {
        if (application.getApplicant() == null || !"rmb.domain.organization.Employee"
                .equals(application.getApplicant().getSource())) {
            return null;
        }
        Employee applicant = objectFactory.get(Employee.class, application.getApplicant().getId());
        return applicant == null ? null : applicant.getEmployeeId();
    }

    private AdvanceApplicationForm formOf(ExpenseApplication application) {
        return application.getEffectiveProposal() == null ? null
                : application.getEffectiveProposal().getAdvanceForm();
    }

    private boolean isSettleable(AdvanceApplicationForm form) {
        return Boolean.TRUE.equals(form.isDisbursed()) || Boolean.TRUE.equals(form.isEconomicallySettled());
    }

    private String sourceOf(ExpenseApplication application) {
        return ExpenseApplication.class.getName();
    }

    private String firstCompanyAccount() {
        if (companyAccountsConfig == null) {
            return null;
        }
        for (String part : companyAccountsConfig.split(",")) {
            String value = part.trim();
            if (!value.isEmpty()) {
                return value;
            }
        }
        return null;
    }

    private String blankToNull(String value) {
        return value == null || value.trim().isEmpty() ? null : value.trim();
    }

    private AdvanceSettlementDto toDto(ExpenseApplication application, AdvanceApplicationForm form,
            Employee employee) {
        boolean owner = isOwner(application, employee);
        boolean settled = Boolean.TRUE.equals(form.isEconomicallySettled());
        ApplicationProposal proposal = application.getEffectiveProposal();
        ExpenseCurrentAccount account = accountDAO.findByApplication(application.getId(), sourceOf(application));
        BigDecimal balance = account == null || account.getBalance() == null ? null
                : account.getBalance().getAmount();
        String direction = directionOf(balance);
        FundArrangement refund = arrangementDAO.findRefundBySource(application.getId(), sourceOf(application));
        FundArrangement supplement = arrangementDAO.findSupplementBySource(application.getId(),
                sourceOf(application));
        return new AdvanceSettlementDto(
                application.getId(),
                applicantEmployeeIdOf(application),
                application.getApplicant() == null ? null : application.getApplicant().getName(),
                proposal == null ? null : proposal.getPurpose(),
                proposal == null ? null : proposal.getCostCenter(),
                proposal == null ? null : proposal.getCostCenterName(),
                form.getAmount() == null ? null : form.getAmount().getAmount(),
                form.getAmount() == null ? null : form.getAmount().getCurrency(),
                balance,
                direction,
                directionLabelOf(direction),
                settled ? "settled" : "disbursed",
                settled ? "经济结清" : "已放款",
                form.getReceivingAccount() == null ? null : form.getReceivingAccount().getAccountNo(),
                form.getReceivingAccount() == null ? null : form.getReceivingAccount().getAccountName(),
                refund == null ? null : refund.getId(),
                refund == null || refund.getAmount() == null ? null : refund.getAmount().getAmount(),
                refund == null ? null : statusOf(refund),
                refund == null ? null : statusLabelOf(statusOf(refund), "refund"),
                refund == null ? null : refund.getDeclaredBy(),
                refund == null ? null : refund.getDeclaredAt(),
                supplement == null ? null : supplement.getId(),
                supplement == null || supplement.getAmount() == null ? null : supplement.getAmount().getAmount(),
                supplement == null ? null : statusOf(supplement),
                supplement == null ? null : statusLabelOf(statusOf(supplement), "supplement"),
                owner,
                !settled && refund == null && "refund".equals(direction),
                owner && refund != null && Boolean.TRUE.equals(refund.isPending()));
    }

    private String directionOf(BigDecimal balance) {
        if (balance == null || balance.signum() == 0) {
            return "square";
        }
        return balance.signum() > 0 ? "refund" : "supplement";
    }

    private String directionLabelOf(String direction) {
        return switch (direction) {
            case "refund" -> "员工需退款给公司";
            case "supplement" -> "公司需补付员工";
            default -> "两清";
        };
    }

    private String statusOf(FundArrangement arrangement) {
        if (Boolean.TRUE.equals(arrangement.isMatched())) {
            return "matched";
        }
        if (Boolean.TRUE.equals(arrangement.isDeclared())) {
            return "declared";
        }
        return "pending";
    }

    private String statusLabelOf(String status, String purpose) {
        return switch (status) {
            case "matched" -> "已匹配";
            case "declared" -> "supplement".equals(purpose) ? "已补付，待核对" : "已执行确认，待匹配到账";
            default -> "待办理";
        };
    }
}
