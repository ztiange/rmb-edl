package rmb.app.authorder;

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

import edu.fudan.langlab.domain.security.User;
import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.common.ApiRejection;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.DirectApplicationForm;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationCategory;
import rmb.domain.authorder.ExpenseApplicationCriteria;
import rmb.domain.authorder.ExpenseApplicationDAO;
import rmb.domain.authorder.integration.ExpenseApplicationService;
import rmb.domain.authorder.port.EmployeeProfilePort;
import rmb.domain.authorder.port.EmployeeReceivingAccount;
import rmb.domain.organization.CostCenter;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeUser;
import rmb.domain.organization.ICostCenterCatalog;

// 直报事由登记（步骤 4，UC-01-02）：本人保存草稿、修改、提交登记、作废草稿与列表查询。
// 受理与状态迁移归 ExpenseApplicationService 与申请形式实体；本控制器只做会话员工解析、
// 入参前置校验与 DTO 投影。本人办理由服务层 assertSelfService 兜底，本层按申请人过滤查询，
// 非本人申请一律按「不存在」处理，不泄露他人在办单据（REV-EXP-13）。
// 员工身份来自会话流程身份桥（REV-AC-07）：未绑定 EmployeeUser 的账号不能登记。
@RestController
@RequestMapping("/api/authorder/direct-applications")
public class DirectApplicationController {

    private static final int MAX_PAGE_SIZE = 100;

    // 申请人 ref 的来源类型；本期 ApplicantRef 只有员工一个绑定
    private static final String EMPLOYEE_SOURCE = "rmb.domain.organization.Employee";

    public record DraftRequest(String purpose, String costCenter) {
    }

    public record AbandonRequest(String reason) {
    }

    // 列表与详情共用：状态取 draft / effective / abandoned，由直报形式多态判定
    public record DirectApplicationDto(Long id, String purpose, String costCenter, String costCenterName,
            String status, String receivingAccountNo, String receivingAccountName,
            Date draftedAt, Date effectiveAt, String abandonedBy, Date abandonedAt, String abandonReason) {
    }

    // 表单前置信息：收款账户来自员工档案（UC-11-01），费用归属候选来自外部成本中心系统（REV-ORG-05）
    public record CostCenterOption(String code, String name) {
    }

    public record OptionsDto(String employeeId, String employeeName,
            String receivingAccountNo, String receivingAccountName, List<CostCenterOption> costCenters) {
    }

    @Autowired
    private ExpenseApplicationService applicationService;

    @Autowired
    private ExpenseApplicationDAO applicationDAO;

    @Autowired
    private EmployeeProfilePort profilePort;

    @Autowired
    private ICostCenterCatalog costCenterCatalog;

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private IObjectFactory objectFactory;

    @GetMapping
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.REGISTER_DIRECT)
    @Transactional(readOnly = true)
    public Map<String, Object> list(@RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        Employee employee = currentEmployee();
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);

        ExpenseApplicationCriteria criteria = objectFactory.createQueryCriteria(ExpenseApplicationCriteria.class);
        criteria.setApplicantId(employee.getId());
        // 同一员工可能同时持有备用金与直报单据，两类共用一张单据表：直报页只看直报类别
        criteria.setCategory(ExpenseApplicationCategory.direct);
        criteria.addDESC("id");
        criteria.setStart(safePage * safeSize);
        criteria.setLimit(safeSize);

        List<DirectApplicationDto> items = new ArrayList<>();
        for (ExpenseApplication application : criteria.list()) {
            items.add(toDto(application));
        }
        return Map.of("items", items, "total", criteria.count(), "page", safePage, "size", safeSize);
    }

    // 新建草稿：步 1–2，事由与费用归属必填，收款账户由员工档案快照取得（UC-01-02 V11）
    @PostMapping
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.REGISTER_DIRECT)
    @Transactional
    public DirectApplicationDto create(@RequestBody DraftRequest req) {
        Employee employee = currentEmployee();
        String purpose = trim(req.purpose());
        String costCenter = trim(req.costCenter());
        requireMaterial(purpose, costCenter);
        return toDto(applicationService.createDirectApplication(employee, employee, purpose, costCenter));
    }

    @GetMapping("/{id}")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.REGISTER_DIRECT)
    @Transactional(readOnly = true)
    public DirectApplicationDto detail(@PathVariable long id) {
        return toDto(requireOwn(id, currentEmployee()));
    }

    // 修改草稿：整单替换当前方案内容，方案身份保持不变（UC-01-02 V1）
    @PutMapping("/{id}")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.REGISTER_DIRECT)
    @Transactional
    public DirectApplicationDto update(@PathVariable long id, @RequestBody DraftRequest req) {
        Employee employee = currentEmployee();
        ExpenseApplication application = requireOwn(id, employee);
        String purpose = trim(req.purpose());
        String costCenter = trim(req.costCenter());
        requireMaterial(purpose, costCenter);
        applicationService.editDirectDraft(employee, application, purpose, costCenter);
        return toDto(application);
    }

    // 提交登记：直报形式直接生效并开立零余额往来账户，不建审批流程（UC-01-02 步骤 3–4）
    @PostMapping("/{id}/submit")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.REGISTER_DIRECT)
    @Transactional
    public DirectApplicationDto submit(@PathVariable long id) {
        Employee employee = currentEmployee();
        ExpenseApplication application = requireOwn(id, employee);
        applicationService.submit(employee, application, new Date());
        return toDto(application);
    }

    // 作废草稿：留痕放弃登记，留痕不可再提交，另起新申请（UC-01-02 V2）
    @PostMapping("/{id}/abandon")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.REGISTER_DIRECT)
    @Transactional
    public DirectApplicationDto abandon(@PathVariable long id, @RequestBody AbandonRequest req) {
        Employee employee = currentEmployee();
        ExpenseApplication application = requireOwn(id, employee);
        applicationService.abandonDirectDraft(employee, application, trim(req.reason()));
        return toDto(application);
    }

    // 表单前置信息：本人员工档案与费用归属候选，供页面在打开表单时取用
    @GetMapping("/options")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.REGISTER_DIRECT)
    @Transactional(readOnly = true)
    public OptionsDto options() {
        Employee employee = currentEmployee();
        EmployeeReceivingAccount account = profilePort.receivingAccountOf(employee.getEmployeeId());
        List<CostCenterOption> costCenters = new ArrayList<>();
        for (CostCenter costCenter : costCenterCatalog.costCentersOf(employee.getEmployeeId())) {
            costCenters.add(new CostCenterOption(costCenter.getCode(), costCenter.getName()));
        }
        return new OptionsDto(employee.getEmployeeId(), employee.getName(),
                account == null ? null : account.getAccountNo(),
                account == null ? null : account.getAccountName(),
                costCenters);
    }

    // 会话流程身份桥：未绑定 EmployeeUser 的账号可登录但不能登记（REV-AC-07）
    private Employee currentEmployee() {
        User user = systemUserService.getCurrentUser();
        if (!(user instanceof EmployeeUser employeeUser) || employeeUser.getEmployee() == null) {
            throw ApiRejection.forbidden("EMPLOYEE_IDENTITY_REQUIRED",
                    "当前账号未绑定员工流程身份，不能登记直报事由");
        }
        return employeeUser.getEmployee();
    }

    // 非本人、非直报类别或非员工来源的申请按不存在处理：不暴露他人在办单据，也不让备用金单据走直报入口
    private ExpenseApplication requireOwn(long id, Employee employee) {
        ExpenseApplication application = applicationDAO.findById(id);
        if (application == null || application.getCategory() != ExpenseApplicationCategory.direct
                || application.getApplicant() == null
                || !Objects.equals(application.getApplicant().getId(), employee.getId())
                || !EMPLOYEE_SOURCE.equals(application.getApplicant().getSource())) {
            throw ApiRejection.notFound("APPLICATION_NOT_FOUND", "费用申请不存在");
        }
        return application;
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

    private DirectApplicationDto toDto(ExpenseApplication application) {
        ApplicationProposal proposal = application.getCurrentProposal();
        DirectApplicationForm form = proposal == null ? null : proposal.getDirectForm();
        return new DirectApplicationDto(
                application.getId(),
                proposal == null ? null : proposal.getPurpose(),
                proposal == null ? null : proposal.getCostCenter(),
                proposal == null ? null : proposal.getCostCenterName(),
                statusOf(application, form),
                form == null || form.getReceivingAccount() == null ? null : form.getReceivingAccount().getAccountNo(),
                form == null || form.getReceivingAccount() == null ? null : form.getReceivingAccount().getAccountName(),
                proposal == null ? null : proposal.getDraftedAt(),
                application.getEffectiveAt(),
                application.getAbandonedBy(),
                application.getAbandonedAt(),
                application.getAbandonReason());
    }

    // 状态判定归直报形式：生效指针优先，其次是形式自身的作废终态，否则为草稿
    private String statusOf(ExpenseApplication application, DirectApplicationForm form) {
        if (application.getEffectiveProposal() != null) {
            return "effective";
        }
        if (form != null && Boolean.TRUE.equals(form.isAbandoned())) {
            return "abandoned";
        }
        return "draft";
    }
}
