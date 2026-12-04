package rmb.agent.authorder;

import java.math.BigDecimal;
import java.util.Date;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import edu.fudan.mylang.pf.IObjectFactory;
import rmb.agent.channel.Actions;
import rmb.agent.channel.Facts;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.organization.Employee;

/**
 * 备用金退款待办的事实投影（UC-01-03 步骤 4–5、REV-EXP-56）。
 *
 * 金额与公司收款资料取该申请的退款安排，不在任务上另存一份：安排是退款金额的权威，
 * 任务只回答「谁要办、办什么」。公司资料来自同一份共享配置，与页面通道同源。
 */
@Component
public class RefundSettlementFacts {

    @Value("${app.evidence.company-name:}")
    private String companyName;

    @Value("${app.fund.company-accounts:}")
    private String companyAccountsConfig;

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private Actions actions;

    public Facts.RefundSettlement of(AdvanceApplication application, FundArrangement refund, Date requestedAt) {
        ApplicationProposal proposal = application.getEffectiveProposal();
        BigDecimal amount = refund == null || refund.getAmount() == null ? null : refund.getAmount().getAmount();
        return new Facts.RefundSettlement(
                application.getId(),
                application.getApplicant() == null ? null : application.getApplicant().getName(),
                applicantEmployeeId(application),
                proposal == null ? null : proposal.getPurpose(),
                proposal == null ? null : proposal.getCostCenter(),
                proposal == null ? null : proposal.getCostCenterName(),
                amount == null ? null : amount.toPlainString(),
                refund == null || refund.getAmount() == null ? null : refund.getAmount().getCurrency(),
                blankToNull(companyName),
                firstCompanyAccount(),
                requestedAt == null ? null : requestedAt.toInstant().toString(),
                actions.forRefundSettlement(refund));
    }

    // 申请人 ref 存的是员工档案主键而非工号；展示与核对须用工号
    private String applicantEmployeeId(AdvanceApplication application) {
        if (application.getApplicant() == null
                || !"rmb.domain.organization.Employee".equals(application.getApplicant().getSource())) {
            return null;
        }
        Employee applicant = objectFactory.get(Employee.class, application.getApplicant().getId());
        return applicant == null ? null : applicant.getEmployeeId();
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
