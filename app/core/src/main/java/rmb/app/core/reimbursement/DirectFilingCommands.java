package rmb.app.core.reimbursement;

import java.util.Date;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.common.ApiRejection;
import rmb.domain.authorder.port.EmployeeReceivingAccount;
import rmb.domain.evidence.CompanyRegistration;
import rmb.domain.evidence.CompanyRegistrationDAO;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.ReimbursementOrderDAO;
import rmb.domain.reimbursement.integration.ReimbursementService;

/**
 * 直报填报的命令编排（UC-02-03、REV-EXP-45/46）：页面通道与助手通道共用同一份。
 *
 * 一次填报同时承载事由、费用归属、消费明细与票据；草稿不产生申请与往来账户，
 * 提交时申请、开户与报销单同成败。材料校验、归属判定与明细写入都在这里，
 * 两个入口只做「解析请求 → 出事实形状」。
 */
@Component
public class DirectFilingCommands {

    @Autowired
    private FilingAccess access;

    @Autowired
    private FilingLines lines;

    @Autowired
    private ReimbursementService reimbursementService;

    @Autowired
    private CompanyRegistrationDAO companyDAO;

    @Autowired
    private ReimbursementOrderDAO orderDAO;

    @Autowired
    private FilingLocks locks;

    // 新建草稿：草稿不产生申请与往来账户
    public ReimbursementOrder create(Employee employee, String purpose, String costCenter) {
        String materialPurpose = trim(purpose);
        String materialCostCenter = trim(costCenter);
        requireMaterial(materialPurpose, materialCostCenter);
        return reimbursementService.createDirectFiling(employee, materialPurpose, materialCostCenter);
    }

    // 补报或作废后重建（V8）：从已生效直报申请进入，创建即绑定；事由、归属与收款账户沿申请只读（REV-EXP-55）。
    public ReimbursementOrder createOn(Employee employee, long applicationId) {
        return reimbursementService.createDirectFilingOn(employee,
                access.requireOwnDirectApplication(applicationId, employee));
    }

    // 整单保存（V1）：事由、归属与明细一次替换；绑定既有申请的补报草稿只保存明细
    public ReimbursementOrder save(Employee employee, long id, String purpose, String costCenter,
            List<FilingLines.LineInput> inputs) {
        ReimbursementOrder order = access.requireOwnDirect(id, employee);
        locks.lock(order);
        access.requireDraft(order);
        // 补报草稿（从未提交且已绑定申请）的事由、归属与收款账户沿申请只读，不接受整单替换
        boolean boundSupplement = order.getSourceApplication() != null && order.getSubmittedAt() == null;
        if (!boundSupplement) {
            String materialPurpose = trim(purpose);
            String materialCostCenter = trim(costCenter);
            requireMaterial(materialPurpose, materialCostCenter);

            // 收款资料由系统按员工主数据取得，员工不可编辑
            order.refreshDirectFiling(employee, materialPurpose, materialCostCenter,
                    requireReceivingAccount(employee));
        }
        lines.replace(order, employee, inputs);
        return order;
    }

    // 一次提交（步骤 4–6）：门禁先于申请建立；申请生效、开户与报销单提交同成败
    public ReimbursementOrder submit(Employee employee, long id) {
        ReimbursementOrder order = access.requireOwnDirect(id, employee);
        locks.lock(order);
        access.requireDraft(order);
        CompanyRegistration company = requireCompany();
        reimbursementService.submitDirectFiling(employee, order, company.getFullName(),
                company.getTaxpayerNo(), new Date());
        return order;
    }

    // 作废草稿（V2）：释放全部占用并留痕；已提交过的填报不能作废
    public ReimbursementOrder abandon(Employee employee, long id, String reason) {
        ReimbursementOrder order = access.requireOwnDirect(id, employee);
        locks.lock(order);
        access.requireDraft(order);
        order.abandonBy(employee, trim(reason));
        return order;
    }

    // 详情读取的归属判定：与写侧同一份规则
    public ReimbursementOrder requireOwn(long id, Employee employee) {
        return access.requireOwnDirect(id, employee);
    }

    private EmployeeReceivingAccount requireReceivingAccount(Employee employee) {
        return orderDAO.requireReceivingAccount(employee);
    }

    private CompanyRegistration requireCompany() {
        CompanyRegistration company = companyDAO.currentCompany();
        if (company == null) {
            throw ApiRejection.badRequest("COMPANY_NOT_CONFIGURED",
                    "公司登记资料未配置，不能提交（缺少公司全称或纳税人识别号）");
        }
        return company;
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
}
