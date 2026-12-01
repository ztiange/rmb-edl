package rmb.app.core.reimbursement;

import org.springframework.stereotype.Component;

import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.persistence.PersistenceContext;
import rmb.domain.evidence.Invoice;
import rmb.domain.reimbursement.ReimbursementOrder;

/**
 * 报销材料写侧共用的数据库锁协议。
 *
 * 报销单锁串行化同一单的保存、提交、作废及材料变更；来源票据锁串行化跨单选入。
 * 所有路径统一先锁报销单、再锁票据，锁内刷新实体，避免用等待前读到的旧状态做判断。
 */
@Component
public class FilingLocks {

    @PersistenceContext
    private EntityManager entityManager;

    public void lock(ReimbursementOrder order) {
        entityManager.flush();
        entityManager.lock(order, LockModeType.PESSIMISTIC_WRITE);
        entityManager.refresh(order);
    }

    public void lock(Invoice invoice) {
        entityManager.flush();
        entityManager.lock(invoice, LockModeType.PESSIMISTIC_WRITE);
        entityManager.refresh(invoice);
    }

    public void refresh(Object entity) {
        entityManager.refresh(entity);
    }
}
