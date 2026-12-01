package rmb.agent.fundexecution;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpServletRequest;
import rmb.agent.channel.ConfirmInChat;
import rmb.agent.channel.Facts;
import rmb.agent.channel.Subjects;
import rmb.agent.channel.WriteGuard;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.core.fundexecution.StatementImportCommands;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.domain.fundexecution.BankStatementBatch;
import rmb.domain.fundexecution.BankStatementBatchDAO;
import rmb.domain.fundexecution.BankStatementPreviewRow;
import rmb.domain.organization.Employee;

/**
 * 银行流水导入（UC-13-01 步骤 3–4、V1–V5）：助手侧的结构化导入入口。
 *
 * 页面通道上传 xls 由 {@code BankStatementExcelParser} 解析；助手通道直接收行数据
 * （模型从对话里的表格或粘贴内容整理成行）。文件格式是页面的事，
 * 「抬头账号须已登记」「整批入库或整批拒绝」是业务的事，两条通道共用 {@code StatementImportCommands}。
 */
@RestController
@RequestMapping("/api/agent/statements")
public class StatementController {

    /** 一行流水：金额为正、方向单列。rowNo/transactionStatus/parseError 缺省由服务端补。 */
    public record RowRequest(Integer rowNo, String bankRef, Date occurredAt, BigDecimal amount, String currency,
            String fundDirection, String counterpartyAccount, String counterpartyName, String rawContent,
            String transactionStatus) {
    }

    public record PreviewRequest(String accountNo, List<RowRequest> rows) {
    }

    public record ImportRequest(String accountNo, String fileName, List<RowRequest> rows) {
    }

    @Autowired
    private StatementImportCommands commands;

    @Autowired
    private BankStatementBatchDAO batchDAO;

    @Autowired
    private Subjects subjects;

    @Autowired
    private WriteGuard guard;

    // 预览：只逐行分类，不落库、不产生批次
    @PostMapping("/preview")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.IMPORT_STATEMENTS)
    @Transactional(readOnly = true)
    public Facts.StatementPreview preview(@RequestBody PreviewRequest req) {
        subjects.requireEmployee();
        List<BankStatementPreviewRow> previews = commands.preview(req.accountNo(), inputsOf(req.rows()));
        List<Facts.StatementRow> items = new ArrayList<>();
        int newCount = 0;
        int duplicateCount = 0;
        int errorCount = 0;
        for (BankStatementPreviewRow preview : previews) {
            items.add(rowFact(preview));
            if (preview.getKind() == rmb.domain.fundexecution.BankStatementRowKind.duplicate) {
                duplicateCount++;
            } else if (preview.getKind() == rmb.domain.fundexecution.BankStatementRowKind.error) {
                errorCount++;
            } else {
                newCount++;
            }
        }
        return new Facts.StatementPreview(Instant.now().toString(), req.accountNo(), items.size(), newCount,
                duplicateCount, errorCount, items);
    }

    // 确认导入：整批入库或整批拒绝，均留批次痕迹；落锤动作，需要确认
    @PostMapping("/import")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.IMPORT_STATEMENTS)
    @Transactional
    public Facts.StatementBatch importRows(@RequestBody ImportRequest req, HttpServletRequest request) {
        Employee employee = subjects.requireEmployee();
        int rows = req == null || req.rows() == null ? 0 : req.rows().size();
        java.math.BigDecimal total = java.math.BigDecimal.ZERO;
        if (req != null && req.rows() != null) {
            for (RowRequest row : req.rows()) {
                if (row != null && row.amount() != null) {
                    total = total.add(row.amount());
                }
            }
        }
        guard.requireConfirmation(request, "importStatements", "statementBatch", 0L, "导入银行流水",
                java.util.List.of(
                        new ConfirmInChat.Item("抬头账号", req == null || req.accountNo() == null ? "（未填）" : req.accountNo()),
                        new ConfirmInChat.Item("来源文件", req == null || req.fileName() == null ? "（未填）" : req.fileName()),
                        new ConfirmInChat.Item("流水", rows + " 笔，合计 " + total.toPlainString() + " CNY"),
                        new ConfirmInChat.Item("导入后", "整批入库或整批拒绝；重复流水会被挡下")));
        BankStatementBatch batch = commands.importRows(req.fileName(), req.accountNo(),
                employee.getEmployeeId(), inputsOf(req.rows()));
        return batchFact(batch);
    }

    // 批次查询：出来纳回看每次导入的结果与异常原因
    @GetMapping("/batches")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.IMPORT_STATEMENTS)
    @Transactional(readOnly = true)
    public Facts.StatementBatchList batches() {
        subjects.requireEmployee();
        List<BankStatementBatch> all = new ArrayList<>();
        for (BankStatementBatch batch : batchDAO.batches()) {
            all.add(batch);
        }
        all.sort(Comparator.comparing(BankStatementBatch::getId, Comparator.nullsLast(Comparator.reverseOrder())));
        List<Facts.StatementBatch> items = new ArrayList<>();
        for (BankStatementBatch batch : all) {
            items.add(batchFact(batch));
        }
        return new Facts.StatementBatchList(Instant.now().toString(), items);
    }

    private List<StatementImportCommands.RowInput> inputsOf(List<RowRequest> rows) {
        List<StatementImportCommands.RowInput> inputs = new ArrayList<>();
        if (rows == null) {
            return inputs;
        }
        int index = 0;
        for (RowRequest row : rows) {
            index++;
            inputs.add(new StatementImportCommands.RowInput(row.rowNo() == null ? index : row.rowNo(),
                    row.bankRef(), row.occurredAt(), row.amount(), row.currency(), row.fundDirection(),
                    row.counterpartyAccount(), row.counterpartyName(), row.rawContent(),
                    row.transactionStatus() == null ? "successful" : row.transactionStatus(), null));
        }
        return inputs;
    }

    private Facts.StatementRow rowFact(BankStatementPreviewRow preview) {
        return new Facts.StatementRow(preview.getRowNo(), preview.getBankRef(),
                preview.getOccurredAt() == null ? null : preview.getOccurredAt().toInstant().toString(),
                preview.getAmount() == null || preview.getAmount().getAmount() == null ? null
                        : preview.getAmount().getAmount().toPlainString(),
                preview.getAmount() == null ? null : preview.getAmount().getCurrency(),
                preview.getFundDirection() == null ? null : preview.getFundDirection().name(),
                preview.getKind() == null ? null : preview.getKind().name(), preview.getReason());
    }

    private Facts.StatementBatch batchFact(BankStatementBatch batch) {
        return new Facts.StatementBatch(batch.getId(), batch.getFileName(), batch.getAccountNo(),
                batch.getImportedBy(),
                batch.getImportedAt() == null ? null : batch.getImportedAt().toInstant().toString(),
                batch.getResult() == null ? null : batch.getResult().name(),
                intOf(batch.getNewCount()), intOf(batch.getDuplicateCount()), intOf(batch.getErrorCount()),
                batch.getErrorMessage(), batch.getStatements() == null ? 0 : batch.getStatements().size());
    }

    private int intOf(Integer value) {
        return value == null ? 0 : value;
    }
}
