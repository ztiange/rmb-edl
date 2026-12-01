package rmb.agent.reimbursement;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpServletRequest;
import rmb.agent.channel.Actions;
import rmb.agent.channel.ConfirmInChat;
import rmb.agent.channel.Facts;
import rmb.agent.channel.Subjects;
import rmb.agent.channel.WriteGuard;
import rmb.app.auth.Permissions;
import rmb.app.common.ApiRejection;
import rmb.app.auth.RequiresPermission;
import rmb.app.core.reimbursement.ExpenseEntryCommands;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.ExpenseEntry;
import rmb.domain.reimbursement.ExpenseEntryDAO;
import rmb.domain.reimbursement.ReimbursementLineDAO;

/**
 * 消费登记（UC-02-01 步骤 2.1）：助手侧的登记与纠正入口。
 *
 * 登记即「我确实花了这笔钱」的事实；草稿期的报销单征召它之后不可改、不可作废。
 * 命令与页面通道共用 {@code ExpenseEntryCommands}，占用校验由领域兜底。
 */
@RestController
@RequestMapping("/api/agent/entries")
public class EntryController {

    private static final String EMPLOYEE_SOURCE = "rmb.domain.organization.Employee";

    // 消费在报销单草稿内登记：filingId 必填（REV-EXP-51，不存在单外消费）
    public record EntryRequest(Long filingId, Date occurredAt, BigDecimal amount, String scene,
            String expenseType, String paymentMethod) {
    }

    public record VoidRequest(String reason) {
    }

    @Autowired
    private ExpenseEntryCommands commands;

    @Autowired
    private ExpenseEntryDAO entryDAO;

    @Autowired
    private ReimbursementLineDAO lineDAO;

    @Autowired
    private Subjects subjects;

    @Autowired
    private Actions actions;

    @Autowired
    private WriteGuard guard;

    // 本人名下已登记的消费主张；occupied 表示已被报销单征召
    @GetMapping
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional(readOnly = true)
    public Facts.EntryList list() {
        Employee employee = subjects.requireEmployee();
        List<Facts.Entry> items = new ArrayList<>();
        for (ExpenseEntry entry : entryDAO.registeredOfApplicant(employee.getId(), EMPLOYEE_SOURCE)) {
            items.add(factOf(entry));
        }
        items.sort(Comparator.comparing(Facts.Entry::occurredAt, Comparator.nullsLast(Comparator.reverseOrder()))
                .thenComparing(Facts.Entry::id, Comparator.reverseOrder()));
        return new Facts.EntryList(Instant.now().toString(), items);
    }

    // 登记一笔消费主张
    @PostMapping
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public Facts.Entry create(@RequestBody EntryRequest req) {
        Employee employee = subjects.requireEmployee();
        if (req.filingId() == null) {
            throw ApiRejection.badRequest("FILING_REQUIRED",
                    "消费登记须指定所属报销单（filingId）");
        }
        return factOf(commands.register(employee, req.filingId(), inputOf(req)));
    }

    @PutMapping("/{id}")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public Facts.Entry edit(@PathVariable long id, @RequestBody EntryRequest req) {
        Employee employee = subjects.requireEmployee();
        return factOf(commands.revise(employee, id, inputOf(req)));
    }

    // 作废：留痕终止该笔消费主张；落锤动作，需要确认
    @PostMapping("/{id}/void")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public Facts.Entry voidEntry(@PathVariable long id, @RequestBody(required = false) VoidRequest req,
            HttpServletRequest request) {
        Employee employee = subjects.requireEmployee();
        Facts.Entry snapshot = factOf(commands.requireOwn(id, employee));
        guard.requireConfirmation(request, "voidEntry", "entry", id, "作废消费主张",
                java.util.List.of(
                        new ConfirmInChat.Item("消费明细", "#" + id),
                        new ConfirmInChat.Item("发生时间", snapshot.occurredAt() == null ? "（未填）" : snapshot.occurredAt()),
                        new ConfirmInChat.Item("金额", snapshot.amount() + " " + snapshot.currency()),
                        new ConfirmInChat.Item("作废原因", req == null || req.reason() == null ? "（未填）" : req.reason()),
                        new ConfirmInChat.Item("作废后", "该笔消费终止，不能再次用于填报")));
        return factOf(commands.voidEntry(employee, id, req == null ? null : req.reason()));
    }

    private ExpenseEntryCommands.EntryInput inputOf(EntryRequest req) {
        return new ExpenseEntryCommands.EntryInput(req.occurredAt(), req.amount(), req.scene(),
                req.expenseType(), req.paymentMethod());
    }

    private Facts.Entry factOf(ExpenseEntry entry) {
        boolean used = Boolean.TRUE.equals(lineDAO.hasLine(entry.getId()));
        return new Facts.Entry(entry.getId(),
                entry.getReimbursementOrder() == null ? null : entry.getReimbursementOrder().getId(),
                iso(entry.getOccurredAt()),
                entry.getAmount() == null ? null : entry.getAmount().getAmount().toPlainString(),
                entry.getAmount() == null ? null : entry.getAmount().getCurrency(),
                entry.getScene(), entry.getExpenseType(), entry.getPaymentMethod(), used,
                actions.forEntry(used));
    }

    private static String iso(Date value) {
        return value == null ? null : value.toInstant().toString();
    }
}
