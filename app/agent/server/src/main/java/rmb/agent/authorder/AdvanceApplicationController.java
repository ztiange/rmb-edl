package rmb.agent.authorder;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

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

import edu.fudan.mylang.pf.IObjectFactory;
import jakarta.servlet.http.HttpServletRequest;
import rmb.agent.channel.Actions;
import rmb.agent.channel.Facts;
import rmb.agent.channel.ConfirmInChat;
import rmb.agent.channel.Subjects;
import rmb.agent.channel.WriteGuard;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.core.authorder.AdvanceApplicationCommands;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationCategory;
import rmb.domain.authorder.ExpenseApplicationCriteria;
import rmb.domain.authorder.port.EmployeeProfilePort;
import rmb.domain.authorder.port.EmployeeReceivingAccount;
import rmb.domain.authorder.port.QuotaLimits;
import rmb.domain.authorder.port.QuotaPolicyPort;
import rmb.domain.organization.CostCenter;
import rmb.domain.organization.Employee;
import rmb.domain.organization.ICostCenterCatalog;

/**
 * 员工侧备用金申请：读事实与办理动作（UC-01-01 步骤 1–3、V1–V3、V5、V7）。
 *
 * 读：本人申请列表、单条事实与表单前置事实；非本人或非备用金类别按不存在处理（REV-EXP-13）。
 * 写：建草稿、改稿、修订属于提议；提交是落锤，过确认门（D7）。命令与页面通道共用
 * {@code AdvanceApplicationCommands}，两个入口的材料校验只有一份。
 */
@RestController
@RequestMapping("/api/agent/applications")
public class AdvanceApplicationController {

    private static final int MAX_PAGE_SIZE = 200;
    private static final String CURRENCY = "CNY";

    public record MaterialRequest(String purpose, String costCenter, BigDecimal amount) {
    }

    public record AbandonRequest(String reason) {
    }

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private Subjects subjects;

    @Autowired
    private Actions actions;

    @Autowired
    private ApplicationFacts facts;

    @Autowired
    private AdvanceApplicationCommands commands;

    @Autowired
    private WriteGuard guard;

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private EmployeeProfilePort profilePort;

    @Autowired
    private ICostCenterCatalog costCenterCatalog;

    @Autowired
    private QuotaPolicyPort quotaPolicyPort;

    // 本人备用金申请：offset 分页，不假装 total；hasMore 由多取一条判定
    @GetMapping
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional(readOnly = true)
    public Facts.ApplicationList list(@RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        Employee employee = systemUserService.requireEmployee();
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);

        ExpenseApplicationCriteria criteria = objectFactory.createQueryCriteria(ExpenseApplicationCriteria.class);
        criteria.setApplicantId(employee.getId());
        criteria.setCategory(ExpenseApplicationCategory.advance);
        criteria.addDESC("id");
        criteria.setStart(safePage * safeSize);
        criteria.setLimit(safeSize + 1);

        List<ExpenseApplication> rows = new ArrayList<>(criteria.list());
        boolean hasMore = rows.size() > safeSize;
        List<Facts.Application> items = new ArrayList<>();
        for (int i = 0; i < Math.min(rows.size(), safeSize); i++) {
            items.add(facts.of(rows.get(i)));
        }
        return new Facts.ApplicationList(Instant.now().toString(), safePage, safeSize, hasMore, items);
    }

    @GetMapping("/{id}")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional(readOnly = true)
    public Facts.ApplicationDetail detail(@PathVariable long id) {
        subjects.requireEmployee();
        return new Facts.ApplicationDetail(Instant.now().toString(), facts.of(subjects.ownApplication(id)));
    }

    // 表单前置事实：收款账户来自员工档案，费用归属与额度来自外部系统；
    // 与页面 options 同一来源，但金额输出为十进制字符串、不带页面 label。
    @GetMapping("/options")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional(readOnly = true)
    public Facts.Options options() {
        Employee employee = systemUserService.requireEmployee();
        EmployeeReceivingAccount account = profilePort.receivingAccountOf(employee.getEmployeeId());
        List<Facts.CostCenter> costCenters = new ArrayList<>();
        for (CostCenter costCenter : costCenterCatalog.costCentersOf(employee.getEmployeeId())) {
            costCenters.add(new Facts.CostCenter(costCenter.getCode(), costCenter.getName()));
        }
        QuotaLimits limits = limitsOf(employee.getEmployeeId());
        return new Facts.Options(Instant.now().toString(), employee.getEmployeeId(), employee.getName(),
                account == null ? null : account.getAccountNo(),
                account == null ? null : account.getAccountName(),
                costCenters,
                limits == null || limits.getSingleLimit() == null ? null
                        : limits.getSingleLimit().toPlainString(),
                limits == null ? null : limits.getOutstandingCountLimit(),
                limits == null || limits.getOutstandingAmountLimit() == null ? null
                        : limits.getOutstandingAmountLimit().toPlainString());
    }

    // 新建草稿：事由、费用归属与金额必填
    @PostMapping
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional
    public Facts.ApplicationDetail create(@RequestBody MaterialRequest req) {
        Employee employee = subjects.requireEmployee();
        return detailOf(commands.create(employee, req.purpose(), req.costCenter(), req.amount()));
    }

    // 修改草稿：整单替换当前方案内容，方案身份不变（V1）
    @PutMapping("/{id}")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional
    public Facts.ApplicationDetail update(@PathVariable long id, @RequestBody MaterialRequest req) {
        Employee employee = subjects.requireEmployee();
        return detailOf(commands.update(employee, id, req.purpose(), req.costCenter(), req.amount()));
    }

    // 提交审批：落锤动作，需要确认
    @PostMapping("/{id}/submit")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional
    public Facts.ApplicationDetail submit(@PathVariable long id, HttpServletRequest request) {
        Employee employee = subjects.requireEmployee();
        // 先装载并核对归属，再生成待确认摘要：非本人申请仍按「不存在」拒绝，不泄露存在性
        Facts.Application snapshot = facts.of(subjects.ownApplication(id));
        guard.requireConfirmation(request, "submitApplication", "application", id, "提交备用金申请", List.of(
                new ConfirmInChat.Item("申请", "#" + id),
                new ConfirmInChat.Item("事由", textOf(snapshot.purpose())),
                new ConfirmInChat.Item("申请金额", snapshot.amount() + " " + snapshot.currency()),
                new ConfirmInChat.Item("费用归属", textOf(snapshot.costCenterName())),
                new ConfirmInChat.Item("提交后", "进入审批，等待审批人处理；提交后不可修改")));
        return detailOf(commands.submit(employee, id));
    }

    private String textOf(String value) {
        return value == null || value.isBlank() ? "（未填）" : value;
    }

    // 驳回后修订：复制业务内容建立新方案，旧方案与旧流程保留（V3）
    @PostMapping("/{id}/revise")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional
    public Facts.ApplicationDetail revise(@PathVariable long id, @RequestBody MaterialRequest req) {
        Employee employee = subjects.requireEmployee();
        return detailOf(commands.revise(employee, id, req.purpose(), req.costCenter(), req.amount()));
    }

    // 作废草稿：留痕放弃，不可再提交（V2）
    @PostMapping("/{id}/abandon")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.APPLY_ADVANCE)
    @Transactional
    public Facts.ApplicationDetail abandon(@PathVariable long id,
            @RequestBody(required = false) AbandonRequest req) {
        Employee employee = subjects.requireEmployee();
        return detailOf(commands.abandon(employee, id, req == null ? null : req.reason()));
    }

    private Facts.ApplicationDetail detailOf(ExpenseApplication application) {
        return new Facts.ApplicationDetail(Instant.now().toString(), facts.of(application));
    }

    private QuotaLimits limitsOf(String employeeId) {
        try {
            return quotaPolicyPort.limitsOf(employeeId, CURRENCY);
        } catch (ValidationException e) {
            return null;
        }
    }
}
