package rmb.agent.reimbursement;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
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
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.core.reimbursement.DirectFilingCommands;
import rmb.app.core.reimbursement.FilingAccess;
import rmb.app.core.reimbursement.FilingEvidenceCommands;
import rmb.app.core.reimbursement.FilingLines;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.domain.authorder.port.EmployeeProfilePort;
import rmb.domain.authorder.port.EmployeeReceivingAccount;
import rmb.domain.evidence.CompanyRegistration;
import rmb.domain.evidence.CompanyRegistrationDAO;
import rmb.domain.organization.CostCenter;
import rmb.domain.organization.Employee;
import rmb.domain.organization.ICostCenterCatalog;
import rmb.domain.reimbursement.DirectFilingCriteria;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.agent.channel.ConfirmInChat;
import rmb.agent.channel.Facts;
import rmb.agent.channel.Subjects;
import rmb.agent.channel.WriteGuard;

/**
 * 直报填报（UC-02-03）：助手侧的整单填报入口。
 *
 * 一次填报同时承载事由、费用归属、消费明细与票据；草稿不产生申请与往来账户，
 * 提交时申请、开户与报销单同成败（REV-EXP-45/46）。命令走与页面通道同一份编排。
 * 消费主张与票据在这里只读：登记与收票是各自的用例，不在本通道内。
 */
@RestController
@RequestMapping("/api/agent")
public class FilingController {

    private static final int MAX_PAGE_SIZE = 200;

    private static final String EMPLOYEE_SOURCE = "rmb.domain.organization.Employee";

    public record MaterialRequest(String purpose, String costCenter) {
    }

    public record LineRequest(Long entryId, List<Long> pairedInvoiceIds, BigDecimal reimburseAmount) {
    }

    public record SaveRequest(String purpose, String costCenter, List<LineRequest> lines) {
    }

    public record AbandonRequest(String reason) {
    }

    @Autowired
    private DirectFilingCommands commands;

    @Autowired
    private FilingEvidenceCommands evidenceCommands;

    @Autowired
    private FilingFacts facts;

    @Autowired
    private Subjects subjects;

    @Autowired
    private WriteGuard guard;

    @Autowired
    private FilingAccess filingAccess;

    @Autowired
    private IObjectFactory objectFactory;




    @Autowired
    private CompanyRegistrationDAO companyDAO;

    @Autowired
    private EmployeeProfilePort profilePort;

    @Autowired
    private ICostCenterCatalog costCenterCatalog;

    // 本人直报填报列表：offset 分页，不假装 total；每条带服务端算出的可办动作
    @GetMapping("/filings")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional(readOnly = true)
    public Facts.FilingList filings(@RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        Employee employee = subjects.requireEmployee();
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);

        DirectFilingCriteria criteria = objectFactory.createQueryCriteria(DirectFilingCriteria.class);
        criteria.setApplicantId(employee.getId());
        criteria.setDirectFiling(true);
        criteria.addDESC("id");
        criteria.setStart(safePage * safeSize);
        criteria.setLimit(safeSize + 1);
        List<ReimbursementOrder> rows = new ArrayList<>(criteria.list());
        boolean hasMore = rows.size() > safeSize;
        List<Facts.Filing> items = new ArrayList<>();
        for (int i = 0; i < Math.min(rows.size(), safeSize); i++) {
            items.add(facts.of(rows.get(i), false));
        }
        return new Facts.FilingList(Instant.now().toString(), safePage, safeSize, hasMore, items);
    }

    // 表单前置事实：收款账户来自员工档案（只读），费用归属来自外部，公司抬头供提交门禁提示
    @GetMapping("/filings/options")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional(readOnly = true)
    public Facts.FilingOptions options() {
        Employee employee = subjects.requireEmployee();
        EmployeeReceivingAccount account = profilePort.receivingAccountOf(employee.getEmployeeId());
        List<Facts.CostCenter> costCenters = new ArrayList<>();
        for (CostCenter costCenter : costCenterCatalog.costCentersOf(employee.getEmployeeId())) {
            costCenters.add(new Facts.CostCenter(costCenter.getCode(), costCenter.getName()));
        }
        CompanyRegistration company = companyDAO.currentCompany();
        return new Facts.FilingOptions(Instant.now().toString(), employee.getEmployeeId(), employee.getName(),
                account == null ? null : account.getAccountNo(),
                account == null ? null : account.getAccountName(),
                costCenters,
                company == null ? null : company.getFullName(),
                company == null ? null : company.getTaxpayerNo());
    }

    @GetMapping("/filings/{id}")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional(readOnly = true)
    public Facts.FilingDetail filing(@PathVariable long id) {
        Employee employee = subjects.requireEmployee();
        return new Facts.FilingDetail(Instant.now().toString(),
                facts.of(commands.requireOwn(id, employee), true));
    }

    // 新建草稿：草稿不产生申请与往来账户
    @PostMapping("/filings")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public Facts.FilingDetail create(@RequestBody MaterialRequest req) {
        Employee employee = subjects.requireEmployee();
        return detailOf(commands.create(employee, req.purpose(), req.costCenter()));
    }

    // 整单保存（V1）：事由、归属与明细一次替换
    @PutMapping("/filings/{id}")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public Facts.FilingDetail save(@PathVariable long id, @RequestBody SaveRequest req) {
        Employee employee = subjects.requireEmployee();
        List<FilingLines.LineInput> lines = new ArrayList<>();
        for (LineRequest line : req.lines() == null ? List.<LineRequest>of() : req.lines()) {
            lines.add(new FilingLines.LineInput(line.entryId(), line.pairedInvoiceIds(),
                    line.reimburseAmount()));
        }
        return detailOf(commands.save(employee, id, req.purpose(), req.costCenter(), lines));
    }

    @PostMapping("/filings/{id}/evidences/{invoiceId}/select")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public Facts.FilingDetail selectEvidence(@PathVariable long id, @PathVariable long invoiceId) {
        Employee employee = subjects.requireEmployee();
        return detailOf(evidenceCommands.selectDirect(employee, id, invoiceId));
    }

    @PostMapping("/filings/{id}/evidences/{invoiceId}/pair/{lineId}")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public Facts.FilingDetail pairEvidence(@PathVariable long id, @PathVariable long invoiceId,
            @PathVariable long lineId) {
        Employee employee = subjects.requireEmployee();
        return detailOf(evidenceCommands.pairDirect(employee, id, lineId, invoiceId));
    }

    @PostMapping("/filings/{id}/evidences/{invoiceId}/unpair/{lineId}")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public Facts.FilingDetail unpairEvidence(@PathVariable long id, @PathVariable long invoiceId,
            @PathVariable long lineId) {
        Employee employee = subjects.requireEmployee();
        return detailOf(evidenceCommands.unpairDirect(employee, id, lineId, invoiceId));
    }

    @DeleteMapping("/filings/{id}/evidences/{invoiceId}")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public Facts.FilingDetail removeEvidence(@PathVariable long id, @PathVariable long invoiceId) {
        Employee employee = subjects.requireEmployee();
        return detailOf(evidenceCommands.removeDirect(employee, id, invoiceId));
    }

    // 一次提交：落锤动作，需要确认；申请生效、开户与报销单提交同成败
    @PostMapping("/filings/{id}/submit")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public Facts.FilingDetail submit(@PathVariable long id, HttpServletRequest request) {
        Employee employee = subjects.requireEmployee();
        // 先装载并核对归属，再生成待确认摘要：非本人单据仍按「不存在」拒绝，不泄露存在性
        ReimbursementOrder order = filingAccess.requireOwnDirect(id, employee);
        Facts.Filing snapshot = facts.of(order, false);
        guard.requireConfirmation(request, "submitFiling", "filing", id, "提交直报报销单", List.of(
                new ConfirmInChat.Item("报销单", "#" + id),
                new ConfirmInChat.Item("事由", textOf(snapshot.purpose())),
                new ConfirmInChat.Item("报销金额", snapshot.reimburseTotal() + " " + snapshot.currency()),
                new ConfirmInChat.Item("明细/票据", snapshot.lineCount() + " 行 / 已选 "
                        + snapshot.selectedInvoices().size() + " 张（未配对 "
                        + snapshot.unpairedInvoices().size() + " 张）"),
                new ConfirmInChat.Item("提交后", "进入审批，提交后不可修改")));
        return detailOf(commands.submit(employee, id));
    }

    private String textOf(String value) {
        return value == null || value.isBlank() ? "（未填）" : value;
    }

    // 作废草稿（V2）：释放全部占用并留痕
    @PostMapping("/filings/{id}/abandon")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public Facts.FilingDetail abandon(@PathVariable long id,
            @RequestBody(required = false) AbandonRequest req) {
        Employee employee = subjects.requireEmployee();
        return detailOf(commands.abandon(employee, id, req == null ? null : req.reason()));
    }

    private Facts.FilingDetail detailOf(ReimbursementOrder order) {
        return new Facts.FilingDetail(Instant.now().toString(), facts.of(order, true));
    }

    private static String iso(java.util.Date value) {
        return value == null ? null : value.toInstant().toString();
    }
}
