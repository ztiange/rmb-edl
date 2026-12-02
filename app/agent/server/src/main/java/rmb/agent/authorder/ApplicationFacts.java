package rmb.agent.authorder;

import java.math.BigDecimal;
import java.util.Date;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.support.AdvanceApplicationStatus;
import rmb.domain.authorder.AdvanceApplicationForm;
import rmb.domain.authorder.ApplicationProposal;
import rmb.domain.authorder.ExpenseApplication;
import rmb.domain.authorder.ExpenseApplicationApproval;
import rmb.domain.authorder.ExpenseApplicationApprovalService;
import rmb.domain.expenseaccount.ExpenseCurrentAccount;
import rmb.domain.expenseaccount.ExpenseCurrentAccountDAO;
import rmb.agent.channel.Actions;
import rmb.agent.channel.Facts;

// 备用金申请的事实投影：与页面 DTO 分开，只保留助手判断需要的事实码。
// 状态判定复用 AdvanceApplicationStatus，避免页面与助手对同一张单给出不同状态。
@Component
public class ApplicationFacts {

    @Autowired
    private ExpenseApplicationApprovalService approvalService;

    @Autowired
    private Actions actions;

    @Autowired
    private ExpenseCurrentAccountDAO accountDAO;

    public Facts.Application of(ExpenseApplication application) {
        ApplicationProposal proposal = application.getCurrentProposal();
        AdvanceApplicationForm form = proposal == null ? null : proposal.getAdvanceForm();
        ExpenseApplicationApproval approval = form == null ? null : approvalService.approvalOf(form);
        BigDecimal amount = form == null || form.getAmount() == null ? null : form.getAmount().getAmount();
        ExpenseCurrentAccount account = accountDAO.findByApplication(application.getId(),
                ExpenseApplication.class.getName());
        return new Facts.Application(
                application.getId(),
                proposal == null ? null : proposal.getPurpose(),
                proposal == null ? null : proposal.getCostCenter(),
                proposal == null ? null : proposal.getCostCenterName(),
                amount == null ? null : amount.toPlainString(),
                form == null || form.getAmount() == null ? null : form.getAmount().getCurrency(),
                account == null || account.getBalance() == null ? null
                        : account.getBalance().getAmount().toPlainString(),
                AdvanceApplicationStatus.of(application, form),
                form == null || form.getReceivingAccount() == null ? null
                        : form.getReceivingAccount().getAccountNo(),
                form == null || form.getReceivingAccount() == null ? null
                        : form.getReceivingAccount().getAccountName(),
                iso(proposal == null ? null : proposal.getDraftedAt()),
                iso(proposal == null ? null : proposal.getSubmittedAt()),
                iso(application.getEffectiveAt()),
                approval == null ? null : approval.getId(),
                approval == null || approval.getOutcome() == null ? null : approval.getOutcome().toString(),
                approval == null ? null : approval.getDecisionComment(),
                approval == null ? null : iso(approval.getDecidedAt()),
                actions.forApplication(application));
    }

    private static String iso(Date value) {
        return value == null ? null : value.toInstant().toString();
    }
}
