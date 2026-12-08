package rmb.domain.caseplan;

import java.util.List;

import org.springframework.stereotype.Component;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;

@Component
public class CaseTaskPackageMigration {

    // Case 迁入集成包不改变任务身份：任务、槽位、轮次、负责人和业务目标都保持原样，
    // 只改写以 Case 全限定名参与的身份键（caseName / slotKey / handlerType / executionKey）。
    private static final List<String[]> CASE_MOVES = List.of(
            new String[] {
                    "rmb.domain.authorder.AdvanceApplicationCase",
                    "rmb.domain.authorder.integration.AdvanceApplicationCase" },
            new String[] {
                    "rmb.domain.reimbursement.AdvanceBalanceCase",
                    "rmb.domain.reimbursement.integration.AdvanceBalanceCase" },
            new String[] {
                    "rmb.domain.reimbursement.ReimbursementCase",
                    "rmb.domain.reimbursement.integration.ReimbursementCase" },
            new String[] {
                    "rmb.domain.fundexecution.FundArrangementCase",
                    "rmb.domain.fundexecution.integration.FundArrangementCase" });

    @PersistenceContext
    private EntityManager entityManager;

    public void moveCasePackages() {
        for (String[] move : CASE_MOVES) {
            moveCase(move[0], move[1]);
        }
    }

    private void moveCase(String previousCase, String currentCase) {
        entityManager.createQuery("""
                update CaseTaskSlot slot
                   set slot.caseName = :currentCase,
                       slot.slotKey = replace(slot.slotKey, :previousCase, :currentCase)
                 where slot.caseName = :previousCase
                """)
                .setParameter("previousCase", previousCase)
                .setParameter("currentCase", currentCase)
                .executeUpdate();
        entityManager.createQuery("""
                update CaseTaskExtension extension
                   set extension.caseName = :currentCase,
                       extension.slotKey = replace(extension.slotKey, :previousCase, :currentCase),
                       extension.handlerType = :currentCase,
                       extension.executionKey = replace(extension.executionKey, :previousCase, :currentCase)
                 where extension.caseName = :previousCase
                """)
                .setParameter("previousCase", previousCase)
                .setParameter("currentCase", currentCase)
                .executeUpdate();
    }
}
