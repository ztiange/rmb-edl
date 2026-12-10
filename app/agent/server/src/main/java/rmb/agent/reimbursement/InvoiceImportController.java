package rmb.agent.reimbursement;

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
import rmb.app.core.reimbursement.InvoiceExcelParser;
import rmb.app.core.reimbursement.InvoiceImportCommands;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.domain.evidence.InvoiceIntakeBatch;
import rmb.domain.evidence.InvoiceIntakeBatchDAO;
import rmb.domain.evidence.InvoiceIntakePreviewRow;
import rmb.domain.evidence.InvoiceIntakeRow;
import rmb.domain.organization.Employee;

/**
 * 发票记录批量导入（UC-16-01 V7、REV-EXP-59）：助手侧的文件上传入口。
 *
 * 清单文件里的一批票据由服务端解析、逐行分类、回显试算；员工确认后整批原子入库或整批拒绝，
 * 批次留痕。助手不解析文件、也不把表格转写成行——行由服务端从文件里读出来。
 * 与页面通道共用 {@link InvoiceImportCommands}，试算与导入同一套校验口径。
 */
@RestController
@RequestMapping("/api/agent/invoices")
public class InvoiceImportController {

    @Autowired
    private InvoiceImportCommands commands;

    @Autowired
    private InvoiceIntakeBatchDAO batchDAO;

    @Autowired
    private Subjects subjects;

    @Autowired
    private WriteGuard guard;

    @Autowired
    private InvoiceExcelParser parser;

    // 试算：解析上传文件并逐行分类，不落库、不产生批次
    @PostMapping(value = "/import/preview", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional(readOnly = true)
    public Facts.InvoiceBatchPreview preview(@RequestParam("file") MultipartFile file) {
        subjects.requireEmployee();
        InvoiceExcelParser.ParsedFile parsed = parseFile(file);
        List<InvoiceIntakePreviewRow> previews = commands.preview(parsed.rows());
        List<Facts.InvoicePreviewRow> items = new ArrayList<>();
        int newCount = 0;
        int duplicateCount = 0;
        int errorCount = 0;
        for (InvoiceIntakePreviewRow preview : previews) {
            items.add(rowFact(preview));
            switch (preview.getKind()) {
                case duplicate -> duplicateCount++;
                case error -> errorCount++;
                default -> newCount++;
            }
        }
        return new Facts.InvoiceBatchPreview(Instant.now().toString(), fileNameOf(file), parsed.headerRowNo(),
                items.size(), newCount, duplicateCount, errorCount, items);
    }

    // 确认导入：整批原子入库或整批拒绝，均留批次痕迹；落锤动作需要会话内确认
    @PostMapping(value = "/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional
    public Facts.InvoiceBatch importFile(@RequestParam("file") MultipartFile file, HttpServletRequest request) {
        Employee employee = subjects.requireEmployee();
        InvoiceExcelParser.ParsedFile parsed = parseFile(file);
        String fileName = fileNameOf(file);
        BigDecimal total = BigDecimal.ZERO;
        for (InvoiceIntakeRow row : parsed.rows()) {
            if (row.getFaceAmount() != null) {
                total = total.add(row.getFaceAmount());
            }
        }
        guard.requireConfirmation(request, "importInvoices", "invoiceBatch", 0L, "导入发票记录",
                List.of(
                        new ConfirmInChat.Item("来源文件", fileName),
                        new ConfirmInChat.Item("票据", parsed.rows().size() + " 张，价税合计 " + total.toPlainString() + " CNY"),
                        new ConfirmInChat.Item("导入后", "整批入库或整批拒绝；异常行会挡下整批，重复行只跳过")),
                // 摘要展示的是文件名与统计；真正入库的是文件内容，必须绑定字节摘要
                List.of("file.sha256=" + digestOfFile(file)));
        InvoiceIntakeBatch batch = commands.importRows(fileName, employee, parsed.rows());
        return batchFact(batch);
    }

    // 批次查询：供员工回看每次导入的结果与异常原因
    @GetMapping("/batches")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.REIMBURSEMENT, action = Permissions.FILE_DIRECT)
    @Transactional(readOnly = true)
    public Facts.InvoiceBatchList batches() {
        subjects.requireEmployee();
        List<InvoiceIntakeBatch> all = new ArrayList<>();
        for (InvoiceIntakeBatch batch : batchDAO.batches()) {
            all.add(batch);
        }
        all.sort(Comparator.comparing(InvoiceIntakeBatch::getImportedAt,
                Comparator.nullsLast(Comparator.reverseOrder())));
        List<Facts.InvoiceBatch> items = new ArrayList<>();
        for (InvoiceIntakeBatch batch : all) {
            items.add(batchFact(batch));
        }
        return new Facts.InvoiceBatchList(Instant.now().toString(), items);
    }

    // 解析不了属前置条件不满足，受理前拒绝、不建批次（REV-EXP-59）
    private InvoiceExcelParser.ParsedFile parseFile(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw ApiRejection.badRequest("INVOICE_FILE_REQUIRED", "请上传要导入的发票记录文件（xls 或 xlsx）");
        }
        try (InputStream input = file.getInputStream()) {
            return parser.parse(input);
        } catch (IOException e) {
            throw ApiRejection.badRequest("INVOICE_FILE_UNREADABLE", "发票记录无法读取：" + e.getMessage());
        } catch (InvoiceExcelParser.InvoiceFileException e) {
            throw ApiRejection.badRequest("INVOICE_FILE_UNREADABLE", e.getMessage());
        }
    }

    private String fileNameOf(MultipartFile file) {
        String name = file.getOriginalFilename();
        return name == null || name.trim().isEmpty() ? "未命名发票记录" : name.trim();
    }

    // 确认凭据绑定文件字节：员工看过摘要后换了文件，重试必须作废
    private String digestOfFile(MultipartFile file) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(file.getBytes()));
        } catch (IOException e) {
            throw ApiRejection.badRequest("INVOICE_FILE_UNREADABLE", "发票记录无法读取：" + e.getMessage());
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("当前运行时不支持 SHA-256", e);
        }
    }

    private Facts.InvoicePreviewRow rowFact(InvoiceIntakePreviewRow preview) {
        return new Facts.InvoicePreviewRow(preview.getRowNo(), preview.getInvoiceNo(), preview.getInvoiceCode(),
                preview.getIssuedAt() == null ? null : preview.getIssuedAt().toInstant().toString(),
                preview.getFaceAmount() == null ? null : preview.getFaceAmount().toPlainString(),
                preview.getKind() == null ? null : preview.getKind().name(), preview.getReason());
    }

    private Facts.InvoiceBatch batchFact(InvoiceIntakeBatch batch) {
        return new Facts.InvoiceBatch(batch.getId(), batch.getFileName(),
                batch.getOperator() == null ? null : batch.getOperator().getName(),
                batch.getImportedAt() == null ? null : batch.getImportedAt().toInstant().toString(),
                batch.getResult() == null ? null : batch.getResult().name(),
                intOf(batch.getNewCount()), intOf(batch.getDuplicateCount()), intOf(batch.getErrorCount()),
                batch.getErrorMessage());
    }

    private int intOf(Integer value) {
        return value == null ? 0 : value;
    }
}
