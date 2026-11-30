package rmb.agent.reimbursement;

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

import edu.fudan.mylang.pf.IObjectFactory;
import jakarta.servlet.http.HttpServletRequest;
import rmb.agent.channel.Facts;
import rmb.agent.channel.Subjects;
import rmb.agent.channel.WriteGuard;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.core.reimbursement.AdvanceFilingCommands;
import rmb.app.core.reimbursement.FilingAccess;
import rmb.app.core.reimbursement.FilingLines;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.domain.authorder.AdvanceApplicationForm;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationCategory;
import rmb.domain.authorder.ExpenseApplicationCriteria;
import rmb.domain.evidence.CompanyRegistration;
import rmb.domain.evidence.CompanyRegistrationDAO;
import rmb.domain.expenseaccount.ExpenseCurrentAccount;
import rmb.domain.expenseaccount.ExpenseCurrentAccountDAO;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.DirectFilingCriteria;
import rmb.domain.reimbursement.ReimbursementOrder;

/**
 * 备用金填报（UC-02-02 步骤 1–4、V2、V11、V16）：引用已放款备用金申请整单填报消费与票据。
 *
 * 事由、费用归属与收款账户沿生效方案定格不可改；申请与往来账户已随放款成立，
 * 提交只做受理门禁并启动报销审批。命令与页面通道共用 {@code AdvanceFilingCommands}。
 */
@RestController
@RequestMapping("/api/agent/advance-filings")
public class AdvanceFilingController {

    private static final int MAX_PAGE_SIZE = 200;

    private static final String APPLICATION_SOURCE = "rmb.domain.authorder.ExpenseApplication";

    public record CreateRequest(Long applicationId) {
    }

    public record LineRequest(Long entryId, List<Long> invoiceIds, java.math.BigDecimal reimburseAmount) {
    }

    public record SaveRequest(List<LineRequest> lines) {
    }

    public record AbandonRequest(String reason) {
    }

    @Autowired
    private AdvanceFilingCommands commands;

    @Autowired
    private FilingAccess access;

    @Autowired
    private FilingFacts facts;

    @Autowired
    private Subjects subjects;

    @Autowired
    private WriteGuard guard;

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private CompanyRegistrationDAO companyDAO;

    @Autowired
    private ExpenseCurrentAccountDAO accountDAO;

    // 本人备用金填报列表：offset 分页，不假装 total；每条带服务端算出的可办动作
    @GetMapping
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_ADVANCE)
    @Transactional(readOnly = true)
    public Facts.AdvanceFilingList list(@RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        Employee employee = subjects.requireEmployee();
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);

        DirectFilingCriteria criteria = objectFactory.createQueryCriteria(DirectFilingCriteria.class);
        criteria.setApplicantId(employee.getId());
        criteria.setDirectFiling(false);
        criteria.addDESC("id");
        criteria.setStart(safePage * safeSize);
        criteria.setLimit(safeSize + 1);
        List<ReimbursementOrder> rows = new ArrayList<>(criteria.list());
        boolean hasMore = rows.size() > safeSize;
        List<Facts.Filing> items = new ArrayList<>();
        for (int i = 0; i < Math.min(rows.size(), safeSize); i++) {
            items.add(facts.of(rows.get(i), false));
        }
        return new Facts.AdvanceFilingList(Instant.now().toString(), safePage, safeSize, hasMore, items);
    }

    // 可关联的备用金申请：本人已放款且未经济结清，余额供分次报销判断
    @GetMapping("/options")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_ADVANCE)
    @Transactional(readOnly = true)
    public Facts.AdvanceFilingOptions options() {
        Employee employee = subjects.requireEmployee();
        CompanyRegistration company = companyDAO.currentCompany();

        ExpenseApplicationCriteria criteria = objectFactory.createQueryCriteria(ExpenseApplicationCriteria.class);
        criteria.setApplicantId(employee.getId());
        criteria.setCategory(ExpenseApplicationCategory.advance);
        criteria.addDESC("id");

        List<Facts.AdvanceFilingOption> applications = new ArrayList<>();
        for (ExpenseApplication application : criteria.list()) {
            ApplicationProposal proposal = application.getEffectiveProposal();
            AdvanceApplicationForm form = proposal == null ? null : proposal.getAdvanceForm();
            if (form == null || !Boolean.TRUE.equals(form.isDisbursed())
                    || Boolean.TRUE.equals(form.isEconomicallySettled())) {
                continue;
            }
            ExpenseCurrentAccount account = accountDAO.findByApplication(application.getId(), APPLICATION_SOURCE);
            applications.add(new Facts.AdvanceFilingOption(application.getId(), proposal.getPurpose(),
                    proposal.getCostCenter(), proposal.getCostCenterName(),
                    form.getAmount() == null ? null : form.getAmount().getAmount().toPlainString(),
                    form.getAmount() == null ? null : form.getAmount().getCurrency(),
                    form.getReceivingAccount() == null ? null : form.getReceivingAccount().getAccountNo(),
                    form.getReceivingAccount() == null ? null : form.getReceivingAccount().getAccountName(),
                    account == null || account.getBalance() == null ? null
                            : account.getBalance().getAmount().toPlainString()));
        }
        return new Facts.AdvanceFilingOptions(Instant.now().toString(), employee.getEmployeeId(),
                employee.getName(), company == null ? null : company.getFullName(),
                company == null ? null : company.getTaxpayerNo(), applications);
    }

    @GetMapping("/{id}")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_ADVANCE)
    @Transactional(readOnly = true)
    public Facts.FilingDetail detail(@PathVariable long id) {
        Employee employee = subjects.requireEmployee();
        return detailOf(access.requireOwnAdvance(id, employee));
    }

    // 新建草稿（步骤 1）：引用已放款备用金申请
    @PostMapping
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_ADVANCE)
    @Transactional
    public Facts.FilingDetail create(@RequestBody CreateRequest req) {
        Employee employee = subjects.requireEmployee();
        return detailOf(commands.create(employee, req.applicationId()));
    }

    // 保存草稿（步骤 2–3、V16）：整单替换明细；事由与归属沿申请定格
    @PutMapping("/{id}")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_ADVANCE)
    @Transactional
    public Facts.FilingDetail save(@PathVariable long id, @RequestBody SaveRequest req) {
        Employee employee = subjects.requireEmployee();
        List<FilingLines.LineInput> inputs = new ArrayList<>();
        for (LineRequest line : req.lines() == null ? List.<LineRequest>of() : req.lines()) {
            inputs.add(new FilingLines.LineInput(line.entryId(), line.invoiceIds(), line.reimburseAmount()));
        }
        return detailOf(commands.save(employee, id, inputs));
    }

    // 提交（步骤 4）：落锤动作，需要确认
    @PostMapping("/{id}/submit")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_ADVANCE)
    @Transactional
    public Facts.FilingDetail submit(@PathVariable long id, HttpServletRequest request) {
        guard.requireConfirmation(request);
        Employee employee = subjects.requireEmployee();
        return detailOf(commands.submit(employee, id));
    }

    // 作废草稿（V2）：释放全部征召占用并留痕；原备用金申请与借款往来不受影响
    @PostMapping("/{id}/abandon")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_ADVANCE)
    @Transactional
    public Facts.FilingDetail abandon(@PathVariable long id,
            @RequestBody(required = false) AbandonRequest req) {
        Employee employee = subjects.requireEmployee();
        return detailOf(commands.abandon(employee, id, req == null ? null : req.reason()));
    }

    private Facts.FilingDetail detailOf(ReimbursementOrder order) {
        return new Facts.FilingDetail(Instant.now().toString(), facts.of(order, true));
    }
}
