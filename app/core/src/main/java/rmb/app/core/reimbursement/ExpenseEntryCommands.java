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
import rmb.domain.reimbursement.integration.ExpenseEntryService;

/**
 * 消费登记的命令编排（UC-02-01 步骤 2.1）：页面通道与助手通道共用。
 *
 * 登记即「我确实花了这笔钱」的事实，草稿期的报销单征召它之后不可改、不可作废；
 * 这些占用校验归领域模型（{@code claimPort.isEntryOccupied}），这里只做控制器级守卫。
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

    public ExpenseEntry register(Employee employee, EntryInput input) {
        requireMaterial(input);
        return entryService.register(employee, input.occurredAt(), money(input.amount()),
                trim(input.scene()), trim(input.expenseType()), trim(input.paymentMethod()));
    }

    // 修改：已被报销单征召的消费主张由领域拒绝
    public ExpenseEntry revise(Employee employee, long id, EntryInput input) {
        ExpenseEntry entry = requireOwn(id, employee);
        requireMaterial(input);
        entry.revise(employee, input.occurredAt(), money(input.amount()),
                trim(input.scene()), trim(input.expenseType()), trim(input.paymentMethod()));
        return entry;
    }

    // 作废：留痕终止该笔消费主张
    public ExpenseEntry voidEntry(Employee employee, long id, String reason) {
        ExpenseEntry entry = requireOwn(id, employee);
        entry.voidBy(employee, new Date(), trim(reason));
        return entry;
    }

    public ExpenseEntry requireOwn(long id, Employee employee) {
        ExpenseEntry entry = entryDAO.findById(id);
        if (entry == null || entry.getOwner() == null
                || !Objects.equals(entry.getOwner().getId(), employee.getId())
                || !EMPLOYEE_SOURCE.equals(entry.getOwner().getSource())) {
            throw ApiRejection.notFound("ENTRY_NOT_FOUND", "消费主张不存在");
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
