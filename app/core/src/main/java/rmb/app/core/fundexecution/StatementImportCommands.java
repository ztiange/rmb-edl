package rmb.app.core.fundexecution;

import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import rmb.app.common.ApiRejection;
import rmb.domain.fundexecution.BankStatementBatch;
import rmb.domain.fundexecution.BankStatementImportService;
import rmb.domain.fundexecution.BankStatementPreviewRow;
import rmb.domain.fundexecution.BankStatementRow;

/**
 * 银行流水导入的业务编排（UC-13-01 步骤 2–4、V1–V5）：页面通道与助手通道共用。
 *
 * 两个通道都收文件：解析由 {@link BankStatementExcelParser} 在应用层做，助手不再把表格
 * 转写成行再提交（UC-13-01 §7.1「解析归应用层」）。这里只写一次的业务判定是
 * 「抬头账号必须是已登记的公司账户」和「整批入库或整批拒绝」。
 */
@Component
public class StatementImportCommands {

    @Autowired
    private BankStatementImportService importService;

    // 已登记的公司账户清单（UC-13-01 前置条件 3）：本期以前置配置提供（REV-EXP-43）
    @Value("${app.fund.company-accounts:}")
    private String companyAccountsConfig;

    /**
     * 一行流水的输入：金额为正、方向单列，与银行文件同口径。
     *
     * rowNo / parseError / transactionStatus 由文件适配层提供：页面通道从 Excel 行号与
     * 借贷列冲突里得出，助手通道直接收结构化数据时为 null / successful。
     * 三者都参与逐行分类，所以必须原样带到领域服务，不能在这一层丢掉。
     */
    public record RowInput(Integer rowNo, String bankRef, Date occurredAt, java.math.BigDecimal amount,
            String currency, String fundDirection, String counterpartyAccount, String counterpartyName,
            String rawContent, String transactionStatus, String parseError) {
    }

    // 预览：只逐行分类，不落库、不产生批次（步骤 2）
    public List<BankStatementPreviewRow> preview(String accountNo, List<RowInput> rows) {
        requireRegisteredAccount(accountNo);
        return importService.previewRows(accountNo, toRows(rows));
    }

    // 确认导入：整批入库或整批拒绝，均留批次痕迹
    public BankStatementBatch importRows(String fileName, String accountNo, String operatorId, List<RowInput> rows) {
        requireRegisteredAccount(accountNo);
        if (rows == null || rows.isEmpty()) {
            throw ApiRejection.badRequest("STATEMENT_ROWS_REQUIRED", "请提供至少一行流水");
        }
        String name = fileName == null || fileName.trim().isEmpty() ? "未命名流水文件" : fileName.trim();
        return importService.importRows(name, accountNo, operatorId, new Date(), toRows(rows));
    }

    public void requireRegisteredAccount(String accountNo) {
        if (accountNo == null || accountNo.trim().isEmpty()) {
            throw ApiRejection.badRequest("STATEMENT_ACCOUNT_REQUIRED", "请提供流水抬头账号");
        }
        if (!registeredAccounts().contains(accountNo.trim())) {
            throw ApiRejection.badRequest("UNREGISTERED_COMPANY_ACCOUNT",
                    "流水抬头账号 " + accountNo.trim() + " 不是已登记的公司账户，不予导入");
        }
    }

    private List<BankStatementRow> toRows(List<RowInput> inputs) {
        List<BankStatementRow> rows = new ArrayList<>();
        if (inputs == null) {
            return rows;
        }
        for (RowInput input : inputs) {
            // 异常行允许字段缺失：逐行分类归 importService，不能在这里提前抛空指针
            BankStatementRow row = new BankStatementRow();
            row.setRowNo(input.rowNo());
            row.setParseError(input.parseError());
            row.setTransactionStatus(input.transactionStatus() == null
                    ? rmb.domain.fundexecution.BankStatementTransactionStatus.successful
                    : rmb.domain.fundexecution.BankStatementTransactionStatus.valueOf(input.transactionStatus()));
            row.setBankRef(input.bankRef());
            row.setOccurredAt(input.occurredAt());
            if (input.amount() == null) {
                // 生成的 POJO 默认带一个金额为 0 的 Money：缺省必须显式置空，
                // 否则「金额不可读」的异常行会被当成 0 元正常行。
                row.setAmount(null);
            } else {
                rmb.domain.Money money = new rmb.domain.Money();
                money.setAmount(input.amount());
                money.setCurrency(input.currency() == null || input.currency().trim().isEmpty()
                        ? "CNY" : input.currency().trim());
                row.setAmount(money);
            }
            if (input.fundDirection() != null && !input.fundDirection().trim().isEmpty()) {
                row.setFundDirection(rmb.domain.fundexecution.FundDirection.valueOf(input.fundDirection().trim()));
            }
            row.setCounterpartyAccount(input.counterpartyAccount());
            row.setCounterpartyName(input.counterpartyName());
            row.setRawContent(input.rawContent());
            rows.add(row);
        }
        return rows;
    }

    /**
     * 文件解析出的行 → 编排输入。页面通道和助手通道都从同一份文件解析，
     * 所以这一层映射也只写一份，避免字段口径在两个控制器里分叉。
     */
    public static List<RowInput> inputsOf(List<BankStatementRow> rows) {
        List<RowInput> inputs = new ArrayList<>();
        if (rows == null) {
            return inputs;
        }
        for (BankStatementRow row : rows) {
            inputs.add(new RowInput(row.getRowNo(), row.getBankRef(), row.getOccurredAt(),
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
}
