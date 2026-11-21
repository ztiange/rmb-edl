package rmb.app.reimbursement;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Objects;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.common.ApiRejection;
import rmb.domain.Money;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.ExpenseEntry;
import rmb.domain.reimbursement.ExpenseEntryDAO;
import rmb.domain.reimbursement.ReimbursementLineDAO;
import rmb.domain.reimbursement.integration.ExpenseEntryService;

// 消费登记（步骤 8，UC-02-01）：本人登记、修改与作废个人消费主张；
// 登记不关联申请或报销单，被草稿征召后不可修改/作废。
@RestController
@RequestMapping("/api/reimbursement/entries")
public class ExpenseEntryController {

    private static final String EMPLOYEE_SOURCE = "rmb.domain.organization.Employee";

    private static final String CURRENCY = "CNY";

    public record EntryRequest(Date occurredAt, BigDecimal amount, String scene, String expenseType,
            String paymentMethod) {
    }

    public record VoidRequest(String reason) {
    }

    public record EntryDto(Long id, Date occurredAt, BigDecimal amount, String currency, String scene,
            String expenseType, String paymentMethod, boolean occupied) {
    }

    @Autowired
    private ExpenseEntryService entryService;

    @Autowired
    private ExpenseEntryDAO entryDAO;

    @Autowired
    private ReimbursementLineDAO lineDAO;

    @Autowired
    private CurrentEmployee currentEmployee;

    @GetMapping
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional(readOnly = true)
    public List<EntryDto> list() {
        Employee employee = currentEmployee.require();
        List<EntryDto> items = new ArrayList<>();
        for (ExpenseEntry entry : entryDAO.registeredOfOwner(employee.getId(), EMPLOYEE_SOURCE)) {
            items.add(toDto(entry));
        }
        items.sort(Comparator.comparing(EntryDto::occurredAt, Comparator.nullsLast(Comparator.reverseOrder()))
                .thenComparing(EntryDto::id, Comparator.reverseOrder()));
        return items;
    }

    @PostMapping
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public EntryDto create(@RequestBody EntryRequest req) {
        Employee employee = currentEmployee.require();
        requireMaterial(req);
        ExpenseEntry entry = entryService.register(employee, req.occurredAt(), money(req.amount()),
                req.scene(), req.expenseType(), req.paymentMethod());
        return toDto(entry);
    }

    @PutMapping("/{id}")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public EntryDto edit(@PathVariable long id, @RequestBody EntryRequest req) {
        Employee employee = currentEmployee.require();
        ExpenseEntry entry = requireOwn(id, employee);
        requireMaterial(req);
        entryService.edit(employee, entry, req.occurredAt(), money(req.amount()),
                req.scene(), req.expenseType(), req.paymentMethod());
        return toDto(entry);
    }

    @PostMapping("/{id}/void")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public EntryDto voidEntry(@PathVariable long id, @RequestBody VoidRequest req) {
        Employee employee = currentEmployee.require();
        ExpenseEntry entry = requireOwn(id, employee);
        entryService.voidEntry(employee, entry, new Date(), req.reason());
        return new EntryDto(entry.getId(), entry.getOccurredAt(), entry.getAmount().getAmount(),
                entry.getAmount().getCurrency(), entry.getScene(), entry.getExpenseType(),
                entry.getPaymentMethod(), false);
    }

    private ExpenseEntry requireOwn(long id, Employee employee) {
        ExpenseEntry entry = entryDAO.findById(id);
        if (entry == null || entry.getOwner() == null
                || !Objects.equals(entry.getOwner().getId(), employee.getId())
                || !EMPLOYEE_SOURCE.equals(entry.getOwner().getSource())) {
            throw ApiRejection.notFound("ENTRY_NOT_FOUND", "消费主张不存在");
        }
        return entry;
    }

    private void requireMaterial(EntryRequest req) {
        if (req.occurredAt() == null) {
            throw ApiRejection.badRequest("OCCURRED_AT_REQUIRED", "请选择消费时间");
        }
        if (req.amount() == null || req.amount().signum() <= 0) {
            throw ApiRejection.badRequest("AMOUNT_REQUIRED", "请输入大于零的消费金额");
        }
        if (blank(req.scene())) {
            throw ApiRejection.badRequest("SCENE_REQUIRED", "请输入消费场景");
        }
        if (blank(req.expenseType())) {
            throw ApiRejection.badRequest("EXPENSE_TYPE_REQUIRED", "请输入费用类型");
        }
        if (blank(req.paymentMethod())) {
            throw ApiRejection.badRequest("PAYMENT_METHOD_REQUIRED", "请输入支付方式");
        }
    }

    private boolean blank(String value) {
        return value == null || value.trim().isEmpty();
    }

    private Money money(BigDecimal amount) {
        Money money = new Money();
        money.setAmount(amount);
        money.setCurrency(CURRENCY);
        return money;
    }

    private EntryDto toDto(ExpenseEntry entry) {
        return new EntryDto(entry.getId(), entry.getOccurredAt(), entry.getAmount().getAmount(),
                entry.getAmount().getCurrency(), entry.getScene(), entry.getExpenseType(),
                entry.getPaymentMethod(), Boolean.TRUE.equals(lineDAO.isEntryOccupied(entry.getId())));
    }
}
