package rmb.app.core.reimbursement;

import java.util.Objects;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.common.ApiRejection;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationCategory;
import rmb.domain.authorder.ExpenseApplicationDAO;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.ReimbursementOrderDAO;

/**
 * 报销单的归属与状态门禁：直报填报与备用金填报共用。
 *
 * 非本人、非对应类别一律按「不存在」处理，不暴露他人在办单据（REV-EXP-13）。
 * 两个通道（页面 / 助手）与两条填报链都走这一份，避免出现「这里 404、那里 403」。
 */
@Component
public class FilingAccess {

    /** 申请人 ref 的来源标识：跨上下文引用只存身份与快照，判定归属时必须同时匹配来源。 */
    private static final String EMPLOYEE_SOURCE = "rmb.domain.organization.Employee";

    @Autowired
    private ReimbursementOrderDAO orderDAO;

    @Autowired
    private ExpenseApplicationDAO applicationDAO;

    // 消费登记只要求单据本人，直报与备用金填报均可承载本单消费。
    public ReimbursementOrder requireOwn(long id, Employee employee) {
        ReimbursementOrder order = orderDAO.findById(id);
        if (order == null || !ownedBy(order, employee)) {
            throw ApiRejection.notFound("FILING_NOT_FOUND", "报销单不存在");
        }
        return order;
    }

    // 直报填报：directFiling = true
    public ReimbursementOrder requireOwnDirect(long id, Employee employee) {
        ReimbursementOrder order = orderDAO.findById(id);
        if (order == null || !Boolean.TRUE.equals(order.getDirectFiling()) || !ownedBy(order, employee)) {
            throw ApiRejection.notFound("FILING_NOT_FOUND", "直报填报不存在");
        }
        return order;
    }

    // 备用金填报：directFiling = false
    public ReimbursementOrder requireOwnAdvance(long id, Employee employee) {
        ReimbursementOrder order = orderDAO.findById(id);
        if (order == null || Boolean.TRUE.equals(order.getDirectFiling()) || !ownedBy(order, employee)) {
            throw ApiRejection.notFound("FILING_NOT_FOUND", "备用金填报不存在");
        }
        return order;
    }

    // 可关联的备用金申请：本人 + 备用金类别
    public ExpenseApplication requireOwnApplication(Long applicationId, Employee employee) {
        ExpenseApplication application = applicationId == null ? null : applicationDAO.findById(applicationId);
        if (application == null || application.getCategory() != ExpenseApplicationCategory.advance
                || application.getApplicant() == null
                || !Objects.equals(application.getApplicant().getId(), employee.getId())
                || !EMPLOYEE_SOURCE.equals(application.getApplicant().getSource())) {
            throw ApiRejection.notFound("APPLICATION_NOT_FOUND", "备用金申请不存在");
        }
        return application;
    }

    // 可关联的直报申请（补报或作废后重建的引用对象）：本人 + 直报类别；非本人或非直报按不存在处理
    public ExpenseApplication requireOwnDirectApplication(Long applicationId, Employee employee) {
        ExpenseApplication application = applicationId == null ? null : applicationDAO.findById(applicationId);
        if (application == null || application.getCategory() != ExpenseApplicationCategory.direct
                || application.getApplicant() == null
                || !Objects.equals(application.getApplicant().getId(), employee.getId())
                || !EMPLOYEE_SOURCE.equals(application.getApplicant().getSource())) {
            throw ApiRejection.notFound("APPLICATION_NOT_FOUND", "直报申请不存在");
        }
        return application;
    }

    public void requireDraft(ReimbursementOrder order) {
        if (!Boolean.TRUE.equals(order.isDraft())) {
            throw ApiRejection.badRequest("FILING_NOT_DRAFT", "只有草稿可修改、提交或作废");
        }
    }

    private boolean ownedBy(ReimbursementOrder order, Employee employee) {
        return order.getApplicant() != null
                && Objects.equals(order.getApplicant().getId(), employee.getId())
                && EMPLOYEE_SOURCE.equals(order.getApplicant().getSource());
    }
}
