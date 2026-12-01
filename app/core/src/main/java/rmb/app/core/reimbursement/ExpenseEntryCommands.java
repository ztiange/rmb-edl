package rmb.app.core.reimbursement;

import java.math.BigDecimal;
import java.util.Date;
import java.util.Objects;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.common.ApiRejection;
import rmb.domain.Money;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.ExpenseEntry;
import rmb.domain.reimbursement.ExpenseEntryDAO;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.integration.ExpenseEntryService;

/**
 * 消费登记的命令编排（UC-02-01）：页面通道与助手通道共用。
 *
 * 消费在报销单草稿内登记，登记即归属该单（REV-EXP-51），不存在单外消费。
 * 可写性由所属报销单状态判定；作废时其报销明细随同移除，这些规则由领域模型兜底，
 * 这里只做控制器级守卫（本人、单据为草稿）。
 */
@Component
public class ExpenseEntryCommands {

    private static final String CURRENCY = "CNY";

    private static final String EMPLOYEE_SOURCE = "rmb.domain.organization.Employee";

    public record EntryInput(Date occurredAt, BigDecimal amount, String scene, String expenseType,
            String paymentMethod) {
    }

    @Autowired
    private ExpenseEntryDAO entryDAO;

    @Autowired
    private ExpenseEntryService entryService;

    @Autowired
    private FilingAccess access;

    @Autowired
    private FilingLocks locks;

    // 在指定报销单草稿内登记：单据归属与本人判定由域服务与领域校验共同保证
    public ExpenseEntry register(Employee employee, long filingId, EntryInput input) {
        ReimbursementOrder order = access.requireOwn(filingId, employee);
        locks.lock(order);
        access.requireDraft(order);
        requireMaterial(input);
        return entryService.register(employee, filingId, input.occurredAt(), money(input.amount()),
                trim(input.scene()), trim(input.expenseType()), trim(input.paymentMethod()));
    }

    // 修改：所属单据不可写时由领域拒绝
    public ExpenseEntry revise(Employee employee, long id, EntryInput input) {
        ExpenseEntry entry = requireOwn(id, employee);
        locks.lock(entry.getReimbursementOrder());
        locks.refresh(entry);
        requireMaterial(input);
        entry.revise(employee, input.occurredAt(), money(input.amount()),
                trim(input.scene()), trim(input.expenseType()), trim(input.paymentMethod()));
        return entry;
    }

    // 作废：留痕终止该笔消费，其报销明细随同移除（经所属报销单执行）
    public ExpenseEntry voidEntry(Employee employee, long id, String reason) {
        ExpenseEntry entry = requireOwn(id, employee);
        locks.lock(entry.getReimbursementOrder());
        locks.refresh(entry);
        entry.getReimbursementOrder().voidEntry(employee, entry, new Date(), trim(reason));
        return entry;
    }

    public ExpenseEntry requireOwn(long id, Employee employee) {
        ExpenseEntry entry = entryDAO.findById(id);
        if (entry == null || entry.getReimbursementOrder() == null
                || entry.getReimbursementOrder().getApplicant() == null
                || !Objects.equals(entry.getReimbursementOrder().getApplicant().getId(), employee.getId())
                || !EMPLOYEE_SOURCE.equals(entry.getReimbursementOrder().getApplicant().getSource())) {
            throw ApiRejection.notFound("ENTRY_NOT_FOUND", "消费明细不存在");
        }
        return entry;
    }

    private void requireMaterial(EntryInput input) {
        if (input.occurredAt() == null) {
            throw ApiRejection.badRequest("OCCURRED_AT_REQUIRED", "请选择消费时间");
        }
        if (input.amount() == null || input.amount().signum() <= 0) {
            throw ApiRejection.badRequest("AMOUNT_REQUIRED", "请输入大于零的消费金额");
        }
        if (blank(input.scene())) {
            throw ApiRejection.badRequest("SCENE_REQUIRED", "请输入消费场景");
        }
        if (blank(input.expenseType())) {
            throw ApiRejection.badRequest("EXPENSE_TYPE_REQUIRED", "请输入费用类型");
        }
        if (blank(input.paymentMethod())) {
            throw ApiRejection.badRequest("PAYMENT_METHOD_REQUIRED", "请输入支付方式");
        }
    }

    private boolean blank(String value) {
        return value == null || value.trim().isEmpty();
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
