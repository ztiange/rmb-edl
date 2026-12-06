package rmb.app.core.reimbursement;

import java.util.Date;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.common.ApiRejection;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.evidence.CompanyRegistration;
import rmb.domain.evidence.CompanyRegistrationDAO;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.integration.ReimbursementService;

/**
 * 备用金填报的命令编排（UC-02-02 步骤 1–4、V2、V11、V16）。
 *
 * 与直报填报的区别只在材料来源：事由、费用归属与收款账户沿已生效方案定格，不接受编辑；
 * 申请与往来账户已随放款成立，提交只做受理门禁并启动报销审批。
 * 明细写入与直报共用 {@link FilingLines}。
 */
@Component
public class AdvanceFilingCommands {

    @Autowired
    private FilingAccess access;

    @Autowired
    private FilingLines lines;

    @Autowired
    private ReimbursementService reimbursementService;

    @Autowired
    private CompanyRegistrationDAO companyDAO;

    @Autowired
    private FilingLocks locks;

    // 新建草稿（步骤 1）：引用已放款备用金申请，币种与费用归属沿生效方案定格。
    // 放款后首张已由系统预建，已有活动草稿时返回该单，不重复建单（REV-EXP-55）。
    public ReimbursementOrder create(Employee employee, Long applicationId) {
        AdvanceApplication application = access.requireOwnApplication(applicationId, employee);
        return reimbursementService.ensureOrder(employee, application);
    }

    // 保存草稿（步骤 2–3、V16）：整单替换明细；事由与归属沿申请定格，收款资料不可编辑
    public ReimbursementOrder save(Employee employee, long id, List<FilingLines.LineInput> inputs) {
        ReimbursementOrder order = access.requireOwnAdvance(id, employee);
        locks.lock(order);
        access.requireDraft(order);
        lines.replace(order, inputs);
        return order;
    }

    // 提交（步骤 4）：门禁直读已冻结材料，不另建申请、不开户
    public ReimbursementOrder submit(Employee employee, long id) {
        ReimbursementOrder order = access.requireOwnAdvance(id, employee);
        locks.lock(order);
        access.requireDraft(order);
        CompanyRegistration company = requireCompany();
        reimbursementService.submitAdvanceFiling(order, company.getFullName(),
                company.getTaxpayerNo(), new Date());
        return order;
    }

    // 作废草稿（V2）：释放全部征召占用并留痕；原备用金申请与借款往来不受影响
    public ReimbursementOrder abandon(Employee employee, long id, String reason) {
        ReimbursementOrder order = access.requireOwnAdvance(id, employee);
        locks.lock(order);
        access.requireDraft(order);
        order.abandon(employee.getName(), new Date(), reason == null ? "" : reason.trim());
        return order;
    }

    private CompanyRegistration requireCompany() {
        CompanyRegistration company = companyDAO.currentCompany();
        if (company == null) {
            throw ApiRejection.badRequest("COMPANY_NOT_CONFIGURED",
                    "公司登记资料未配置，不能提交（缺少公司全称或纳税人识别号）");
        }
        return company;
    }
}
