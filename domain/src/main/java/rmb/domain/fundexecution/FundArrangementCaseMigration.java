package rmb.domain.fundexecution;

import org.springframework.stereotype.Component;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;

@Component
public class FundArrangementCaseMigration {

    // 保留历史 Case 全限定名：V_0_13 的 CaseTaskPackageMigration 负责统一迁入集成包。
    private static final String FUND_CASE = "rmb.domain.fundexecution.FundArrangementCase";
    private static final String FUND_HOST = "rmb.domain.fundexecution.FundArrangement";

    @PersistenceContext
    private EntityManager entityManager;

    // 两个旧 Case 各有不同的任务声明，因此合并后仍各自保有槽位及历史轮次。
    public void moveTaskSlots() {
        moveCase("rmb.domain.fundexecution.FundPendingCase");
        moveCase("rmb.domain.fundexecution.FundMatchingCase");
    }

    private void moveCase(String previousCase) {
        entityManager.createQuery("""
                update CaseTaskSlot slot
                   set slot.caseName = :mergedCase,
                       slot.slotKey = replace(slot.slotKey, :previousCase, :mergedCase)
                 where slot.caseName = :previousCase
                """)
                .setParameter("previousCase", previousCase)
                .setParameter("mergedCase", FUND_CASE)
                .executeUpdate();
        entityManager.createQuery("""
                update CaseTaskExtension extension
                   set extension.caseName = :mergedCase,
                       extension.slotKey = replace(extension.slotKey, :previousCase, :mergedCase),
                       extension.handlerType = :mergedCase,
                       extension.executionKey = replace(extension.executionKey, :previousCase, :mergedCase)
                 where extension.caseName = :previousCase
                """)
                .setParameter("previousCase", previousCase)
                .setParameter("mergedCase", FUND_CASE)
                .executeUpdate();
    }

    // 保留原任务和轮次，把宿主及任务目标一起迁移到退款安排。
    public void moveRefundTask(String previousKey, Long arrangementId) {
        String newKey = FUND_CASE + "|" + FUND_HOST + "|" + arrangementId + "|AdvanceRefundTask";
        entityManager.createQuery("""
                update CaseTaskSlot slot
                   set slot.caseName = :caseName, slot.hostType = :hostType, slot.hostId = :hostId,
                       slot.slotKey = :newKey
                 where slot.slotKey = :previousKey
                """)
                .setParameter("caseName", FUND_CASE)
                .setParameter("hostType", FUND_HOST)
                .setParameter("hostId", arrangementId)
                .setParameter("newKey", newKey)
                .setParameter("previousKey", previousKey)
                .executeUpdate();
        entityManager.createQuery("""
                update CaseTaskExtension extension
                   set extension.caseName = :caseName, extension.hostType = :hostType,
                       extension.hostId = :hostId, extension.slotKey = :newKey,
                       extension.targetType = :hostType, extension.targetId = :hostId,
                       extension.handlerType = :caseName,
                       extension.executionKey = replace(extension.executionKey, :previousKey, :newKey)
                 where extension.slotKey = :previousKey
                """)
                .setParameter("caseName", FUND_CASE)
                .setParameter("hostType", FUND_HOST)
                .setParameter("hostId", arrangementId)
                .setParameter("newKey", newKey)
                .setParameter("previousKey", previousKey)
                .executeUpdate();
    }
}
