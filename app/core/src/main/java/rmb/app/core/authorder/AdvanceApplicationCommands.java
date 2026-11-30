package rmb.app.core.authorder;

import java.math.BigDecimal;
import java.util.Date;
import java.util.Objects;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.common.ApiRejection;
import rmb.domain.Money;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationCategory;
import rmb.domain.authorder.ExpenseApplicationDAO;
import rmb.domain.authorder.integration.ExpenseApplicationService;
import rmb.domain.organization.Employee;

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
    private ExpenseApplicationDAO applicationDAO;

    @Autowired
    private ExpenseApplicationService applicationService;

    // 新建草稿：步骤 1–2，事由、费用归属与金额必填，收款账户由员工档案快照取得（V7）
    public ExpenseApplication create(Employee employee, String purpose, String costCenter, BigDecimal amount) {
        String materialPurpose = trim(purpose);
        String materialCostCenter = trim(costCenter);
        requireMaterial(materialPurpose, materialCostCenter, amount);
        return applicationService.createAdvanceApplication(employee, employee, materialPurpose, materialCostCenter,
                money(amount));
    }

    // 修改草稿：整单替换当前方案内容，方案身份保持不变（V1）
    public ExpenseApplication update(Employee employee, long id, String purpose, String costCenter,
            BigDecimal amount) {
        ExpenseApplication application = requireOwn(id, employee);
        String materialPurpose = trim(purpose);
        String materialCostCenter = trim(costCenter);
        requireMaterial(materialPurpose, materialCostCenter, amount);
        application.getCurrentProposal().getAdvanceForm().editDraft(employee, materialPurpose, materialCostCenter,
                money(amount));
        return application;
    }

    // 提交受理：额度与预算门禁通过后冻结方案，并同步建立审批流程与待办（步骤 3–4、V5、V7）
    public ExpenseApplication submit(Employee employee, long id) {
        ExpenseApplication application = requireOwn(id, employee);
        application.submit(employee, new Date());
        return application;
    }

    // 驳回后修订：复制业务内容建立新方案与新技术形式，旧方案与旧流程保留（V3）
    public ExpenseApplication revise(Employee employee, long id, String purpose, String costCenter,
            BigDecimal amount) {
        ExpenseApplication application = requireOwn(id, employee);
        String materialPurpose = trim(purpose);
        String materialCostCenter = trim(costCenter);
        requireMaterial(materialPurpose, materialCostCenter, amount);
        application.getCurrentProposal().getAdvanceForm().revise(employee, materialPurpose, materialCostCenter,
                money(amount));
        return application;
    }

    // 作废草稿：留痕放弃申请，留痕不可再提交，另起新申请（V2）
    public ExpenseApplication abandon(Employee employee, long id, String reason) {
        ExpenseApplication application = requireOwn(id, employee);
        application.abandon(employee, new Date(), trim(reason));
        return application;
    }

    // 非本人或非备用金类别的申请按不存在处理：不暴露他人在办单据的存在性（REV-EXP-13）
    public ExpenseApplication requireOwn(long id, Employee employee) {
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
