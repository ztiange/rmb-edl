package rmb.app.core.authorder;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.Date;
import java.util.Objects;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.common.ApiRejection;
import rmb.domain.Money;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.authorder.AdvanceApplicationDAO;
import rmb.domain.authorder.integration.ExpenseApplicationService;
import rmb.domain.organization.CostCenter;
import rmb.domain.organization.Employee;
import rmb.domain.organization.ICostCenterCatalog;

/**
 * 备用金申请的命令编排：页面通道与助手通道共用同一条路径。
 *
 * 两个通道是两个进程，各自的控制器只做「解析请求 → 出事实形状」，
 * 材料校验、归属判定与领域调用必须只有一份，否则同一条用例在两个入口上会给出不同结论。
 * 业务规则仍归 EDL 模型（提交、批准、冻结都在实体上）；这里只保留控制器级的守卫。
 */
@Component
public class AdvanceApplicationCommands {

    private static final String CURRENCY = "CNY";

    /** 申请人 ref 的来源标识：跨上下文引用只存身份与快照，判定归属时必须同时匹配来源。 */
    private static final String EMPLOYEE_SOURCE = "rmb.domain.organization.Employee";

    @Autowired
    private AdvanceApplicationDAO applicationDAO;

    @Autowired
    private ExpenseApplicationService applicationService;

    @Autowired
    private ICostCenterCatalog costCenterCatalog;

    // 新建草稿：步骤 1–2，事由、费用归属与金额必填，收款账户由员工档案快照取得（V7）
    public AdvanceApplication create(Employee employee, String purpose, String costCenter, BigDecimal amount) {
        String materialPurpose = trim(purpose);
        String materialCostCenter = costCenterCodeOf(employee, trim(costCenter));
        requireMaterial(materialPurpose, materialCostCenter, amount);
        return applicationService.createAdvanceApplication(employee, materialPurpose, materialCostCenter,
                money(amount));
    }

    // 修改草稿：更新当前提交轮次内容，申请与轮次身份均保持不变（V1）
    public AdvanceApplication update(Employee employee, long id, String purpose, String costCenter,
            BigDecimal amount) {
        AdvanceApplication application = requireOwn(id, employee);
        String materialPurpose = trim(purpose);
        String materialCostCenter = costCenterCodeOf(employee, trim(costCenter));
        requireMaterial(materialPurpose, materialCostCenter, amount);
        application.editDraft(materialPurpose, materialCostCenter, money(amount));
        return application;
    }

    // 提交受理：额度与预算门禁通过后冻结方案，并同步建立审批流程与待办（步骤 3–4、V5、V7）
    public AdvanceApplication submit(Employee employee, long id) {
        AdvanceApplication application = requireOwn(id, employee);
        application.submit(new Date());
        return application;
    }

    // 驳回后修订：同一申请建立下一提交轮次，旧轮次与旧流程保留（V3）
    public AdvanceApplication revise(Employee employee, long id, String purpose, String costCenter,
            BigDecimal amount) {
        AdvanceApplication application = requireOwn(id, employee);
        String materialPurpose = trim(purpose);
        String materialCostCenter = costCenterCodeOf(employee, trim(costCenter));
        requireMaterial(materialPurpose, materialCostCenter, amount);
        application.revise(materialPurpose, materialCostCenter, money(amount));
        return application;
    }

    // 作废草稿：留痕放弃申请，留痕不可再提交，另起新申请（V2）
    public AdvanceApplication abandon(Employee employee, long id, String reason) {
        AdvanceApplication application = requireOwn(id, employee);
        application.abandon(employee, new Date(), trim(reason));
        return application;
    }

    // 非本人备用金申请按不存在处理：不暴露他人在办单据的存在性（REV-EXP-13）
    public AdvanceApplication requireOwn(long id, Employee employee) {
        AdvanceApplication application = applicationDAO.findById(id);
        if (application == null || application.getApplicant() == null
                || !Objects.equals(application.getApplicant().getId(), employee.getId())
                || !EMPLOYEE_SOURCE.equals(application.getApplicant().getSource())) {
            throw ApiRejection.notFound("APPLICATION_NOT_FOUND", "费用申请不存在");
        }
        return application;
    }

    /**
     * 费用归属归一：员工与助手都可能说名称（「研发中心-平台组」），而领域只认编码。
     *
     * 编码原样命中就原样用；否则按名称精确命中且唯一时换成该编码。名称对应多个编码时不猜，
     * 直接让对方给编码。空值留给 {@code requireMaterial} 报「请选择费用归属」。
     */
    private String costCenterCodeOf(Employee employee, String raw) {
        if (raw.isEmpty()) {
            return raw;
        }
        Collection<CostCenter> candidates = costCenterCatalog.costCentersOf(employee.getEmployeeId());
        if (candidates == null) {
            return raw;
        }
        for (CostCenter candidate : candidates) {
            if (raw.equals(candidate.getCode())) {
                return raw;
            }
        }
        CostCenter byName = null;
        for (CostCenter candidate : candidates) {
            if (!raw.equals(candidate.getName())) {
                continue;
            }
            if (byName != null) {
                throw ApiRejection.badRequest("COST_CENTER_AMBIGUOUS", "费用归属名称对应多个编码，请改用编码");
            }
            byName = candidate;
        }
        return byName == null ? raw : byName.getCode();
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

    private String trim(String value) {
        return value == null ? "" : value.trim();
    }

    private Money money(BigDecimal amount) {
        Money money = new Money();
        money.setAmount(amount);
        money.setCurrency(CURRENCY);
        return money;
    }
}
