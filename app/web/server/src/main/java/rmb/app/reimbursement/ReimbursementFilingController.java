package rmb.app.reimbursement;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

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
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.common.ApiRejection;
import rmb.app.core.reimbursement.DirectFilingCommands;
import rmb.app.core.reimbursement.FilingEvidenceCommands;
import rmb.app.core.reimbursement.FilingLines;
import rmb.domain.evidence.CompanyRegistration;
import rmb.domain.evidence.CompanyRegistrationDAO;
import rmb.domain.authorder.port.EmployeeProfilePort;
import rmb.domain.authorder.port.EmployeeReceivingAccount;
import rmb.domain.organization.CostCenter;
import rmb.domain.organization.Employee;
import rmb.domain.organization.ICostCenterCatalog;
import rmb.domain.reimbursement.DirectFilingCriteria;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.ReimbursementOrderDAO;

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

    public record LineRequest(Long entryId, List<Long> pairedInvoiceIds, BigDecimal reimburseAmount) {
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


    @Autowired
    private FilingView filingView;

    @Autowired
    private ReimbursementOrderDAO orderDAO;




    @Autowired
    private EmployeeProfilePort profilePort;

    @Autowired
    private ICostCenterCatalog costCenterCatalog;

    @Autowired
    private CurrentEmployee currentEmployee;

    @Autowired
    private DirectFilingCommands commands;

    @Autowired
    private FilingEvidenceCommands evidenceCommands;

    @Autowired
    private CompanyRegistrationDAO companyDAO;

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

        List<FilingView.FilingDto> items = new ArrayList<>();
        for (ReimbursementOrder order : criteria.list()) {
            items.add(filingView.toDto(order, false));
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
    public FilingView.FilingDto create(@RequestBody MaterialRequest req) {
        Employee employee = currentEmployee.require();
        return filingView.toDto(commands.create(employee, req.purpose(), req.costCenter()), true);
    }

    // 补报或作废后重建（V8）：从已生效直报申请发起，创建即绑定，事由、归属与收款账户沿申请只读（REV-EXP-55）。
    @PostMapping("/from-application/{applicationId}")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public FilingView.FilingDto createOnApplication(@PathVariable long applicationId) {
        Employee employee = currentEmployee.require();
        return filingView.toDto(commands.createOn(employee, applicationId), true);
    }

    @GetMapping("/{id}")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional(readOnly = true)
    public FilingView.FilingDto detail(@PathVariable long id) {
        return filingView.toDto(commands.requireOwn(id, currentEmployee.require()), true);
    }

    // 保存草稿（V1）：整单替换事由、归属与明细；收款资料由服务层按主数据重新取得，员工不可编辑。
    @PutMapping("/{id}")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public FilingView.FilingDto save(@PathVariable long id, @RequestBody SaveRequest req) {
        Employee employee = currentEmployee.require();
        List<FilingLines.LineInput> lines = new ArrayList<>();
        for (LineRequest lineReq : req.lines() == null ? List.<LineRequest>of() : req.lines()) {
            lines.add(new FilingLines.LineInput(lineReq.entryId(), lineReq.pairedInvoiceIds(),
                    lineReq.reimburseAmount()));
        }
        return filingView.toDto(commands.save(employee, id, req.purpose(), req.costCenter(), lines), true);
    }

    @PostMapping("/{id}/evidences/{invoiceId}/select")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public FilingView.FilingDto selectEvidence(@PathVariable long id, @PathVariable long invoiceId) {
        Employee employee = currentEmployee.require();
        return filingView.toDto(evidenceCommands.selectDirect(employee, id, invoiceId), true);
    }

    @PostMapping("/{id}/evidences/{invoiceId}/pair/{lineId}")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public FilingView.FilingDto pairEvidence(@PathVariable long id, @PathVariable long invoiceId,
            @PathVariable long lineId) {
        Employee employee = currentEmployee.require();
        return filingView.toDto(evidenceCommands.pairDirect(employee, id, lineId, invoiceId), true);
    }

    @PostMapping("/{id}/evidences/{invoiceId}/unpair/{lineId}")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public FilingView.FilingDto unpairEvidence(@PathVariable long id, @PathVariable long invoiceId,
            @PathVariable long lineId) {
        Employee employee = currentEmployee.require();
        return filingView.toDto(evidenceCommands.unpairDirect(employee, id, lineId, invoiceId), true);
    }

    @DeleteMapping("/{id}/evidences/{invoiceId}")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public FilingView.FilingDto removeEvidence(@PathVariable long id, @PathVariable long invoiceId) {
        Employee employee = currentEmployee.require();
        return filingView.toDto(evidenceCommands.removeDirect(employee, id, invoiceId), true);
    }

    // 一次提交（步骤 4–6）：门禁先于申请建立；申请生效、开户与报销单提交同成败。
    @PostMapping("/{id}/submit")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public FilingView.FilingDto submit(@PathVariable long id) {
        Employee employee = currentEmployee.require();
        return filingView.toDto(commands.submit(employee, id), true);
    }

    // 作废草稿（V2）：释放全部占用并留痕；已提交过的填报不能作废，继续报销须另起新填报。
    @PostMapping("/{id}/abandon")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public FilingView.FilingDto abandon(@PathVariable long id, @RequestBody AbandonRequest req) {
        Employee employee = currentEmployee.require();
        return filingView.toDto(commands.abandon(employee, id, req.reason()), true);
    }
}
