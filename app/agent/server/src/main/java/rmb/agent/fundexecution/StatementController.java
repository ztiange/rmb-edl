package rmb.agent.fundexecution;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import jakarta.servlet.http.HttpServletRequest;
import rmb.agent.channel.ConfirmInChat;
import rmb.agent.channel.Facts;
import rmb.agent.channel.Subjects;
import rmb.agent.channel.WriteGuard;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.common.ApiRejection;
import rmb.app.core.fundexecution.BankStatementExcelParser;
import rmb.app.core.fundexecution.StatementFileArchive;
import rmb.app.core.fundexecution.StatementImportCommands;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.domain.fundexecution.BankStatementBatch;
import rmb.domain.fundexecution.BankStatementBatchDAO;
import rmb.domain.fundexecution.BankStatementPreviewRow;
import rmb.domain.organization.Employee;

/**
 * 银行流水导入（UC-13-01 步骤 1–4、V1–V5）：助手侧的文件上传入口。
 *
 * 导入以文件为事实来源（UC-13-01 §7.1「解析归应用层」）：助手把员工本机的流水文件原样上传，
 * 服务端解析、逐行分类、回显预览，员工确认后整批入库；原件按批次留存供追溯。
 * 助手不解析文件、也不先整理成行——行由服务端从文件里读出来，避免「模型转写」变成事实来源。
 * 抬头账号须已登记、整批入库或整批拒绝，与页面通道共用 {@link StatementImportCommands}。
 */
@RestController
@RequestMapping("/api/agent/statements")
public class StatementController {

    @Autowired
    private StatementImportCommands commands;

    @Autowired
    private BankStatementBatchDAO batchDAO;

    @Autowired
    private Subjects subjects;

    @Autowired
    private WriteGuard guard;

    @Autowired
    private BankStatementExcelParser parser;

    @Autowired
    private StatementFileArchive archive;

    // 预览：解析上传文件并逐行分类，不落库、不产生批次（步骤 2）
    @PostMapping(value = "/preview", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.IMPORT_STATEMENTS)
    @Transactional(readOnly = true)
    public Facts.StatementPreview preview(@RequestParam("file") MultipartFile file) {
        subjects.requireEmployee();
        BankStatementExcelParser.ParsedFile parsed = parseFile(file);
        List<BankStatementPreviewRow> previews = commands.preview(parsed.accountNo(),
                StatementImportCommands.inputsOf(parsed.rows()));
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
        return new Facts.StatementPreview(Instant.now().toString(), fileNameOf(file), parsed.accountNo(),
                parsed.accountName(), parsed.headerRowNo(), items.size(), newCount, duplicateCount, errorCount, items);
    }

    // 确认导入：整批入库或整批拒绝，均留批次痕迹；落锤动作，需要会话内确认（步骤 3–4）
    @PostMapping(value = "/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.IMPORT_STATEMENTS)
    @Transactional
    public Facts.StatementBatch importFile(@RequestParam("file") MultipartFile file, HttpServletRequest request) {
        Employee employee = subjects.requireEmployee();
        BankStatementExcelParser.ParsedFile parsed = parseFile(file);
        String fileName = fileNameOf(file);
        BigDecimal total = BigDecimal.ZERO;
        for (rmb.domain.fundexecution.BankStatementRow row : parsed.rows()) {
            if (row.getAmount() != null && row.getAmount().getAmount() != null) {
                total = total.add(row.getAmount().getAmount());
            }
        }
        guard.requireConfirmation(request, "importStatements", "statementBatch", 0L, "导入银行流水",
                List.of(
                        new ConfirmInChat.Item("抬头账号", parsed.accountNo()),
                        new ConfirmInChat.Item("来源文件", fileName),
                        new ConfirmInChat.Item("流水", parsed.rows().size() + " 笔，合计 " + total.toPlainString() + " CNY"),
                        new ConfirmInChat.Item("导入后", "整批入库或整批拒绝；重复流水会被挡下")),
                // 摘要展示的是文件名与统计；真正入库的是文件内容，必须绑定字节摘要
                List.of("file.sha256=" + digestOfFile(file)));
        BankStatementBatch batch = commands.importRows(fileName, parsed.accountNo(),
                employee.getEmployeeId(), StatementImportCommands.inputsOf(parsed.rows()));
        archiveBytes(file, batch, parsed.accountNo(), employee.getEmployeeId());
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

    // 解析上传文件：解析不了属前置条件不满足，受理前拒绝、不建批次（REV-EXP-48）
    private BankStatementExcelParser.ParsedFile parseFile(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw ApiRejection.badRequest("STATEMENT_FILE_REQUIRED", "请上传要导入的银行流水文件（xls 或 xlsx）");
        }
        try (InputStream input = file.getInputStream()) {
            return parser.parse(input);
        } catch (IOException e) {
            throw ApiRejection.badRequest("STATEMENT_FILE_UNREADABLE", "流水文件无法读取：" + e.getMessage());
        } catch (BankStatementExcelParser.StatementFileException e) {
            throw ApiRejection.badRequest("STATEMENT_FILE_UNREADABLE", e.getMessage());
        }
    }

    // 原件留存是取证面，失败不阻断导入（见 StatementFileArchive）
    private void archiveBytes(MultipartFile file, BankStatementBatch batch, String accountNo, String importedBy) {
        try {
            archive.archive(batch.getId(), fileNameOf(file), file.getBytes(), accountNo, importedBy);
        } catch (IOException e) {
            // 读取失败已在解析时挡住；这里只剩落盘问题，交由 archive 记警告
        }
    }

    private String fileNameOf(MultipartFile file) {
        String name = file.getOriginalFilename();
        return name == null || name.trim().isEmpty() ? "未命名流水文件" : name.trim();
    }

    // 确认凭据绑定文件字节：员工看过摘要后换了文件，重试必须作废
    private String digestOfFile(MultipartFile file) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(file.getBytes()));
        } catch (IOException e) {
            throw ApiRejection.badRequest("STATEMENT_FILE_UNREADABLE", "流水文件无法读取：" + e.getMessage());
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("当前运行时不支持 SHA-256", e);
        }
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
