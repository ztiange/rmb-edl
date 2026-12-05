package rmb.app.authorder;

import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.common.ApiRejection;
import rmb.app.core.authorder.AdvanceSettlementCommands;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.authorder.AdvanceApplicationCriteria;
import rmb.domain.authorder.integration.AdvanceSettlementService;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.organization.Employee;

// 备用金结清（步骤 12，UC-01-03 主流程与 V1、V2、V3）：
// 余额方向决定入口——员工欠公司由员工或财务发起退款，公司欠员工等待报销认账转入的补付，
// 零余额由认账流程直接平账。退款安排由本人执行确认（登记「已办理」）；补付执行确认与流水核对仍归资金执行页面。
// 本人入口受 settleAdvance 约束，跨员工列表与代发起另需 settleAdvanceAny（职责不代授权）。
// 余额二选一与退款待办由统一任务查询给出，这里只保留结清清单、发起与声明。
@RestController
@RequestMapping("/api/authorder/advance-settlements")
public class AdvanceSettlementController {

    // 退款办理指引：公司收款资料来自部署配置（本期无公司账户登记用例，REV-EXP-43）。
    public record SettlementOptionsDto(String companyName, String companyAccountNo, String currency, String note) {
    }

    @Autowired
    private AdvanceSettlementService settlementService;

    @Autowired
    private AdvanceSettlementCommands settlementCommands;

    @Autowired
    private FundArrangementDAO arrangementDAO;

    @Autowired
    private AccountDAO accessAccountDAO;

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private AdvanceSettlementView view;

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
        AdvanceApplicationCriteria criteria = objectFactory.createQueryCriteria(AdvanceApplicationCriteria.class);
        if (!all) {
            criteria.setApplicantId(employee.getId());
        }
        criteria.addDESC("id");
        List<AdvanceSettlementView.AdvanceSettlementDto> items = new ArrayList<>();
        for (AdvanceApplication application : criteria.list()) {
            if (!isSettleable(application)) {
                continue;
            }
            items.add(view.toDto(application, employee));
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

    // 步骤 1–3：按实际往来余额发起退款结清；金额由领域按余额生成，页面不传金额。
    // 顺序与副作用（挡重复 → 作废空白草稿 → 形成退款安排与待办）归 core 的共享编排，助手通道同源。
    @PostMapping("/{applicationId}/refund")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.SETTLE_ADVANCE)
    @Transactional
    public AdvanceSettlementView.AdvanceSettlementDto initiateRefund(@PathVariable long applicationId) {
        Employee employee = currentEmployee();
        AdvanceApplication application = requireApplication(applicationId, employee);
        settlementCommands.initiateRefund(application);
        return view.toDto(application, employee);
    }

    // 步骤 5：退款办理由借款员工本人声明「已办理」；财务可代发起但不代声明。
    // 声明经领域入口同时结束借款人的退款待办（REV-EXP-56），随后安排转入待匹配。
    @PostMapping("/{applicationId}/declare")
    @RequiresPermission(resource = Permissions.AUTHORDER, action = Permissions.SETTLE_ADVANCE)
    @Transactional
    public AdvanceSettlementView.AdvanceSettlementDto declare(@PathVariable long applicationId) {
        Employee employee = currentEmployee();
        AdvanceApplication application = requireApplication(applicationId, employee);
        if (!view.isOwner(application, employee)) {
            throw ApiRejection.forbidden("REFUND_DECLARATION_BY_OWNER_ONLY", "退款办理声明须由借款员工本人办理");
        }
        FundArrangement arrangement = arrangementDAO.findRefundBySource(application.getId(),
                AdvanceApplication.class.getName());
        if (arrangement == null) {
            throw ApiRejection.badRequest("REFUND_ARRANGEMENT_NOT_FOUND", "尚未发起退款结清，不能声明已办理");
        }
        if (!Boolean.TRUE.equals(arrangement.isPending())) {
            throw ApiRejection.badRequest("REFUND_ARRANGEMENT_DECLARED", "退款安排已声明或已匹配，不能重复声明");
        }
        settlementService.declareRefund(application, employee.getName(), new Date());
        return view.toDto(application, employee);
    }

    private Employee currentEmployee() {
        return systemUserService.requireEmployee("当前账号未绑定员工流程身份，不能办理备用金结清");
    }

    private boolean canSettleAny() {
        return Boolean.TRUE.equals(accessAccountDAO.isAllowed(systemUserService.currentAccountId(),
                Permissions.AUTHORDER, Permissions.SETTLE_ADVANCE_ANY));
    }

    // 非本人且无代发起权限按不存在处理：不暴露他人借款的存在性
    private AdvanceApplication requireApplication(long applicationId, Employee employee) {
        AdvanceApplication application = objectFactory.get(AdvanceApplication.class, applicationId);
        if (application == null) {
            throw ApiRejection.notFound("APPLICATION_NOT_FOUND", "备用金申请不存在");
        }
        if (!view.isOwner(application, employee) && !canSettleAny()) {
            throw ApiRejection.notFound("APPLICATION_NOT_FOUND", "备用金申请不存在");
        }
        return application;
    }

    private boolean isSettleable(AdvanceApplication advance) {
        return Boolean.TRUE.equals(advance.isDisbursed())
                || Boolean.TRUE.equals(advance.isRefundRequested())
                || Boolean.TRUE.equals(advance.isRefundDeclared())
                || Boolean.TRUE.equals(advance.isEconomicallySettled());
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
}
