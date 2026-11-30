package rmb.app.fundexecution;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import edu.fudan.langlab.domain.security.User;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.common.ApiRejection;
import rmb.app.core.fundexecution.StatementImportCommands;
import rmb.domain.Money;
import rmb.domain.fundexecution.BankStatementBatch;
import rmb.domain.fundexecution.BankStatementBatchDAO;
import rmb.domain.fundexecution.BankStatementBatchResult;
import rmb.domain.fundexecution.BankStatementPreviewRow;
import rmb.domain.fundexecution.BankStatementRow;
import rmb.domain.fundexecution.BankStatementRowKind;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeUser;

// 银行流水批量导入（步骤 6，UC-13-01 步骤 1–4、V1、V3、V4、V5）：
// 出纳上传单 sheet Excel → 逐行预览分类（可入库 / 重复 / 异常）→ 确认导入整批入库或整批拒绝 → 批次可查。
// 文件解析在应用层（REV-EXP-43），业务判定在模型；抬头账号须是已登记的公司账户，
// 不满足属前置条件、不受理导入，也就不产生批次留痕。
@RestController
@RequestMapping("/api/fundexecution/statements")
public class BankStatementImportController {

    public record PreviewRowDto(Integer rowNo, String bankRef, Date occurredAt, BigDecimal amount, String currency,
            String fundDirection, String fundDirectionLabel, String kind, String kindLabel, String reason) {
    }

    public record PreviewDto(String accountNo, String accountName, int headerRowNo, int total, int newCount,
            int duplicateCount, int errorCount, List<PreviewRowDto> items) {
    }

    public record BatchDto(Long id, String fileName, String accountNo, String importedBy, Date importedAt,
            String result, String resultLabel, int newCount, int duplicateCount, int errorCount, String errorMessage,
            int statementCount) {
    }

    @Autowired
    private BankStatementExcelParser parser;

    @Autowired
    private StatementImportCommands commands;

    @Autowired
    private BankStatementBatchDAO batchDAO;

    @Autowired
    private SessionSystemUserService systemUserService;

    // 已登记的公司账户清单（UC-13-01 前置条件 3）：本期以前置配置提供（REV-EXP-43）
    @Value("${app.fund.company-accounts:}")
    private String companyAccountsConfig;

    // 预览：只逐行分类，不落库、不产生批次（UC-13-01 步骤 2）
    @PostMapping("/preview")
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.IMPORT_STATEMENTS)
    @Transactional(readOnly = true)
    public PreviewDto preview(@RequestParam("file") MultipartFile file) {
        BankStatementExcelParser.ParsedFile parsed = parseFile(file);
        List<PreviewRowDto> items = new ArrayList<>();
        int newCount = 0;
        int duplicateCount = 0;
        int errorCount = 0;
        for (BankStatementPreviewRow preview : previewRowsOf(parsed)) {
            items.add(toDto(preview));
            if (preview.getKind() == BankStatementRowKind.duplicate) {
                duplicateCount++;
            } else if (preview.getKind() == BankStatementRowKind.error) {
                errorCount++;
            } else {
                newCount++;
            }
        }
        return new PreviewDto(parsed.accountNo(), parsed.accountName(), parsed.headerRowNo(), items.size(), newCount,
                duplicateCount, errorCount, items);
    }

    // 确认导入：整批入库或整批拒绝，均留批次痕迹（UC-13-01 步骤 3–4、V1–V5）
    @PostMapping("/import")
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.IMPORT_STATEMENTS)
    @Transactional
    public BatchDto importFile(@RequestParam("file") MultipartFile file) {
        BankStatementExcelParser.ParsedFile parsed = parseFile(file);
        Employee employee = currentEmployee();
        BankStatementBatch batch = commands.importRows(fileNameOf(file), parsed.accountNo(),
                employee.getEmployeeId(), inputsOf(parsed.rows()));
        return toDto(batch);
    }

    // 批次查询：出纳回看每次导入的结果与异常原因
    @GetMapping("/batches")
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.IMPORT_STATEMENTS)
    @Transactional(readOnly = true)
    public Map<String, Object> batches() {
        List<BankStatementBatch> all = new ArrayList<>();
        for (BankStatementBatch batch : batchDAO.batches()) {
            all.add(batch);
        }
        all.sort(Comparator.comparing(BankStatementBatch::getId, Comparator.nullsLast(Comparator.reverseOrder())));
        List<BatchDto> items = new ArrayList<>();
        for (BankStatementBatch batch : all) {
            items.add(toDto(batch));
        }
        return Map.of("items", items, "total", items.size());
    }

    // 解析文件并校验抬头账号：解析不了或账号未登记都在受理前拒绝，不建批次（REV-EXP-43）
    private BankStatementExcelParser.ParsedFile parseFile(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw ApiRejection.badRequest("STATEMENT_FILE_REQUIRED", "请选择要导入的银行流水文件");
        }
        BankStatementExcelParser.ParsedFile parsed;
        try (InputStream input = file.getInputStream()) {
            parsed = parser.parse(input);
        } catch (IOException e) {
            throw ApiRejection.badRequest("STATEMENT_FILE_UNREADABLE", "流水文件无法读取：" + e.getMessage());
        } catch (BankStatementExcelParser.StatementFileException e) {
            throw ApiRejection.badRequest("STATEMENT_FILE_UNREADABLE", e.getMessage());
        }
        if (!registeredAccounts().contains(parsed.accountNo())) {
            throw ApiRejection.badRequest("UNREGISTERED_COMPANY_ACCOUNT",
                    "流水文件抬头账号 " + parsed.accountNo() + " 不是已登记的公司账户，不予导入");
        }
        return parsed;
    }

    // 预览走共享编排：抬头账号校验与逐行分类只有一份
    private List<BankStatementPreviewRow> previewRowsOf(BankStatementExcelParser.ParsedFile parsed) {
        return commands.preview(parsed.accountNo(), inputsOf(parsed.rows()));
    }

    private List<StatementImportCommands.RowInput> inputsOf(List<BankStatementRow> rows) {
        List<StatementImportCommands.RowInput> inputs = new ArrayList<>();
        for (BankStatementRow row : rows) {
            inputs.add(new StatementImportCommands.RowInput(row.getRowNo(), row.getBankRef(), row.getOccurredAt(),
                    row.getAmount() == null ? null : row.getAmount().getAmount(),
                    row.getAmount() == null ? null : row.getAmount().getCurrency(),
                    row.getFundDirection() == null ? null : row.getFundDirection().name(),
                    row.getCounterpartyAccount(), row.getCounterpartyName(), row.getRawContent(),
                    row.getTransactionStatus() == null ? null : row.getTransactionStatus().name(),
                    row.getParseError()));
        }
        return inputs;
    }

    private Set<String> registeredAccounts() {
        Set<String> accounts = new LinkedHashSet<>();
        if (companyAccountsConfig == null) {
            return accounts;
        }
        for (String part : companyAccountsConfig.split(",")) {
            String trimmed = part.trim();
            if (!trimmed.isEmpty()) {
                accounts.add(trimmed);
            }
        }
        return accounts;
    }

    private String fileNameOf(MultipartFile file) {
        String name = file.getOriginalFilename();
        return name == null || name.trim().isEmpty() ? "未命名流水文件" : name.trim();
    }

    // 会话流程身份桥：未绑定 EmployeeUser 的账号可登录但不能导入（REV-AC-07）
    private Employee currentEmployee() {
        User user = systemUserService.getCurrentUser();
        if (!(user instanceof EmployeeUser employeeUser) || employeeUser.getEmployee() == null) {
            throw ApiRejection.forbidden("EMPLOYEE_IDENTITY_REQUIRED",
                    "当前账号未绑定员工流程身份，不能导入银行流水");
        }
        return employeeUser.getEmployee();
    }

    private PreviewRowDto toDto(BankStatementPreviewRow preview) {
        Money amount = preview.getAmount();
        return new PreviewRowDto(preview.getRowNo(), preview.getBankRef(), preview.getOccurredAt(),
                amount == null ? null : amount.getAmount(), amount == null ? null : amount.getCurrency(),
                preview.getFundDirection() == null ? null : preview.getFundDirection().name(),
                directionLabelOf(preview.getFundDirection()),
                preview.getKind() == null ? null : preview.getKind().name(),
                kindLabelOf(preview.getKind()), preview.getReason());
    }

    private BatchDto toDto(BankStatementBatch batch) {
        return new BatchDto(batch.getId(), batch.getFileName(), batch.getAccountNo(), batch.getImportedBy(),
                batch.getImportedAt(),
                batch.getResult() == null ? null : batch.getResult().name(),
                resultLabelOf(batch.getResult()),
                intOf(batch.getNewCount()), intOf(batch.getDuplicateCount()), intOf(batch.getErrorCount()),
                batch.getErrorMessage(),
                batch.getStatements() == null ? 0 : batch.getStatements().size());
    }

    private int intOf(Integer value) {
        return value == null ? 0 : value;
    }

    private String directionLabelOf(FundDirection direction) {
        return FundDirectionLabels.labelOf(direction);
    }

    private String kindLabelOf(BankStatementRowKind kind) {
        if (kind == null) {
            return null;
        }
        return switch (kind) {
            case newRow -> "可入库";
            case duplicate -> "重复，不新增";
            case error -> "异常";
        };
    }

    private String resultLabelOf(BankStatementBatchResult result) {
        if (result == null) {
            return null;
        }
        return switch (result) {
            case stored -> "已入库";
            case rejected -> "整批拒绝";
        };
    }
}
