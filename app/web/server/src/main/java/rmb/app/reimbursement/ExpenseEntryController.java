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
import rmb.app.core.reimbursement.ExpenseEntryCommands;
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

    // 消费在报销单草稿内登记：filingId 必填（REV-EXP-51，不存在单外消费）
    public record EntryRequest(Long filingId, Date occurredAt, BigDecimal amount, String scene,
            String expenseType, String paymentMethod) {
    }

    public record VoidRequest(String reason) {
    }

    public record EntryDto(Long id, Long filingId, Date occurredAt, BigDecimal amount, String currency,
            String scene, String expenseType, String paymentMethod, boolean used) {
    }

    @Autowired
    private ExpenseEntryCommands commands;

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
        for (ExpenseEntry entry : entryDAO.registeredOfApplicant(employee.getId(), EMPLOYEE_SOURCE)) {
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
        if (req.filingId() == null) {
            throw rmb.app.common.ApiRejection.badRequest("FILING_REQUIRED",
                    "消费登记须指定所属报销单（在报销单草稿内登记）");
        }
        return toDto(commands.register(employee, req.filingId(), inputOf(req)));
    }

    @PutMapping("/{id}")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public EntryDto edit(@PathVariable long id, @RequestBody EntryRequest req) {
        Employee employee = currentEmployee.require();
        return toDto(commands.revise(employee, id, inputOf(req)));
    }

    @PostMapping("/{id}/void")
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public EntryDto voidEntry(@PathVariable long id, @RequestBody VoidRequest req) {
        Employee employee = currentEmployee.require();
        return toDto(commands.voidEntry(employee, id, req.reason()));
    }

    private ExpenseEntryCommands.EntryInput inputOf(EntryRequest req) {
        return new ExpenseEntryCommands.EntryInput(req.occurredAt(), req.amount(), req.scene(),
                req.expenseType(), req.paymentMethod());
    }

    private Money money(BigDecimal amount) {
        Money money = new Money();
        money.setAmount(amount);
        money.setCurrency(CURRENCY);
        return money;
    }

    private EntryDto toDto(ExpenseEntry entry) {
        return new EntryDto(entry.getId(),
                entry.getReimbursementOrder() == null ? null : entry.getReimbursementOrder().getId(),
                entry.getOccurredAt(), entry.getAmount().getAmount(),
                entry.getAmount().getCurrency(), entry.getScene(), entry.getExpenseType(),
                entry.getPaymentMethod(), Boolean.TRUE.equals(lineDAO.hasLine(entry.getId())));
    }
}
