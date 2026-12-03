package rmb.app.core.fundexecution;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.apache.poi.openxml4j.exceptions.InvalidFormatException;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.springframework.stereotype.Component;

import rmb.domain.Money;
import rmb.domain.fundexecution.BankStatementRow;
import rmb.domain.fundexecution.BankStatementTransactionStatus;
import rmb.domain.fundexecution.FundDirection;

// 银行流水文件解析（UC-13-01 §7.1、REV-EXP-43）：单 sheet Excel，抬头区 + 明细表头行 + 数据行。
// 解析只回答「文件里的行是什么」：借贷两列冲突、日期或金额不可读等一律记为该行的 parseError，
// 由模型整批拒绝并留痕；字段口径的业务判定在模型里，这里不重复。
@Component
public class BankStatementExcelParser {

    // 解析结果：抬头账号/账户名 + 已解析行；解析不了整个文件时抛 StatementFileException。
    public record ParsedFile(String accountNo, String accountName, int headerRowNo, List<BankStatementRow> rows) {
    }

    public static class StatementFileException extends RuntimeException {
        public StatementFileException(String message) {
            super(message);
        }
    }

    private static final String COL_DATE = "交易日期";
    private static final String COL_TIME = "交易时间";
    private static final String COL_DEBIT = "借方金额";
    private static final String COL_CREDIT = "贷方金额";
    private static final String COL_COUNTERPARTY_ACCOUNT = "对方账号";
    private static final String COL_COUNTERPARTY_NAME = "对方户名";
    private static final String COL_BANK_REF = "交易流水号";
    private static final String COL_STATUS = "记录状态";
    private static final String COL_ACCOUNT_NO = "账号";
    private static final String COL_ACCOUNT_NAME = "账户名称";

    public ParsedFile parse(InputStream input) {
        try (Workbook workbook = WorkbookFactory.create(input)) {
            if (workbook.getNumberOfSheets() == 0) {
                throw new StatementFileException("流水文件没有工作表");
            }
            Sheet sheet = workbook.getSheetAt(0);
            DataFormatter formatter = new DataFormatter();
            int headerRowNo = findHeaderRow(sheet, formatter);
            Map<String, Integer> columns = headerColumns(sheet.getRow(headerRowNo), formatter);
            String accountNo = headerValueOf(sheet, formatter, headerRowNo, COL_ACCOUNT_NO);
            String accountName = headerValueOf(sheet, formatter, headerRowNo, COL_ACCOUNT_NAME);
            if (accountNo == null) {
                throw new StatementFileException("流水文件缺少抬头账号");
            }
            List<BankStatementRow> rows = new ArrayList<>();
            for (int index = headerRowNo + 1; index <= sheet.getLastRowNum(); index++) {
                Row row = sheet.getRow(index);
                String bankRef = textAt(row, columns.get(COL_BANK_REF), formatter);
                if (isBlankRow(row, formatter)) {
                    continue;
                }
                rows.add(toRow(row, index + 1, columns, formatter, bankRef));
            }
            return new ParsedFile(accountNo, accountName, headerRowNo + 1, rows);
        } catch (IOException | InvalidFormatException e) {
            throw new StatementFileException("流水文件无法读取：" + e.getMessage());
        } catch (StatementFileException e) {
            throw e;
        } catch (RuntimeException e) {
            throw new StatementFileException("流水文件无法读取：" + e.getMessage());
        }
    }

    // 明细表头行：前 20 行里同时含「交易流水号」与借贷金额列的那一行。
    private int findHeaderRow(Sheet sheet, DataFormatter formatter) {
        int limit = Math.min(sheet.getLastRowNum(), 19);
        for (int index = 0; index <= limit; index++) {
            Row row = sheet.getRow(index);
            if (row == null) {
                continue;
            }
            Map<String, Integer> columns = headerColumns(row, formatter);
            if (columns.containsKey(COL_BANK_REF) && columns.containsKey(COL_DEBIT) && columns.containsKey(COL_CREDIT)) {
                return index;
            }
        }
        throw new StatementFileException("流水文件缺少明细表头（需要交易流水号与借贷金额列）");
    }

    private Map<String, Integer> headerColumns(Row row, DataFormatter formatter) {
        Map<String, Integer> columns = new LinkedHashMap<>();
        if (row == null) {
            return columns;
        }
        for (int index = 0; index < row.getLastCellNum(); index++) {
            String title = textAt(row, index, formatter);
            if (title != null && !columns.containsKey(title)) {
                columns.put(title, index);
            }
        }
        return columns;
    }

    // 抬头账号/账户名写在明细表头之上，形如「账号 | 989900...」。
    private String headerValueOf(Sheet sheet, DataFormatter formatter, int headerRowNo, String title) {
        for (int index = 0; index < headerRowNo; index++) {
            Row row = sheet.getRow(index);
            if (row == null) {
                continue;
            }
            for (int cellIndex = 0; cellIndex < row.getLastCellNum(); cellIndex++) {
                String label = textAt(row, cellIndex, formatter);
                if (!title.equals(label)) {
                    continue;
                }
                for (int valueIndex = cellIndex + 1; valueIndex < row.getLastCellNum(); valueIndex++) {
                    String value = textAt(row, valueIndex, formatter);
                    if (value != null && !value.isEmpty()) {
                        return value;
                    }
                }
            }
        }
        return null;
    }

    private BankStatementRow toRow(Row row, int rowNo, Map<String, Integer> columns, DataFormatter formatter,
            String bankRef) {
        BankStatementRow result = new BankStatementRow();
        result.setRowNo(rowNo);
        result.setBankRef(bankRef);
        result.setCounterpartyAccount(textAt(row, columns.get(COL_COUNTERPARTY_ACCOUNT), formatter));
        result.setCounterpartyName(textAt(row, columns.get(COL_COUNTERPARTY_NAME), formatter));
        result.setOccurredAt(occurredAtOf(textAt(row, columns.get(COL_DATE), formatter),
                textAt(row, columns.get(COL_TIME), formatter)));
        result.setRawContent(rawContentOf(row, formatter));
        result.setTransactionStatus(statusOf(textAt(row, columns.get(COL_STATUS), formatter)));

        BigDecimal debit = amountOf(textAt(row, columns.get(COL_DEBIT), formatter));
        BigDecimal credit = amountOf(textAt(row, columns.get(COL_CREDIT), formatter));
        if ((debit != null) == (credit != null)) {
            // 借贷无法归一：该行没有可信金额，连同方向一起置空（datatype 默认 Money 是 0，不置空会显示成 0.00）
            result.setAmount(null);
            result.setFundDirection(null);
            result.setParseError("借方与贷方金额必须恰好一列有值");
            return result;
        }
        BigDecimal amount = debit != null ? debit : credit;
        result.setFundDirection(debit != null ? FundDirection.payment : FundDirection.refund);
        Money money = new Money();
        money.setAmount(amount);
        money.setCurrency("CNY");
        result.setAmount(money);
        if (result.getOccurredAt() == null) {
            result.setParseError("交易日期不可读");
        }
        return result;
    }

    private boolean isBlankRow(Row row, DataFormatter formatter) {
        if (row == null) {
            return true;
        }
        for (int index = 0; index < row.getLastCellNum(); index++) {
            String value = textAt(row, index, formatter);
            if (value != null && !value.isEmpty()) {
                return false;
            }
        }
        return true;
    }

    private String textAt(Row row, Integer index, DataFormatter formatter) {
        if (row == null || index == null) {
            return null;
        }
        Cell cell = row.getCell(index, Row.MissingCellPolicy.RETURN_BLANK_AS_NULL);
        if (cell == null) {
            return null;
        }
        String value = formatter.formatCellValue(cell);
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    // 日期列可能是 20261008，也可能是日期单元格；时间列 163139 合并为同一天内的时间点。
    private Date occurredAtOf(String dateText, String timeText) {
        String digits = dateText == null ? "" : dateText.replaceAll("[^0-9]", "");
        String timeDigits = timeText == null ? "" : timeText.replaceAll("[^0-9]", "");
        String pattern;
        String value;
        if (digits.length() == 8) {
            pattern = "yyyyMMdd";
            value = digits;
            if (timeDigits.length() >= 6) {
                pattern = "yyyyMMddHHmmss";
                value = digits + timeDigits.substring(0, 6);
            }
        } else if (digits.length() == 14) {
            pattern = "yyyyMMddHHmmss";
            value = digits;
        } else {
            return null;
        }
        try {
            SimpleDateFormat format = new SimpleDateFormat(pattern);
            format.setLenient(false);
            return format.parse(value);
        } catch (ParseException e) {
            return null;
        }
    }

    // 金额列可能带千分位或空白；0 视为该方向未发生。
    private BigDecimal amountOf(String text) {
        if (text == null) {
            return null;
        }
        String normalized = text.replace(",", "").replace(" ", "");
        if (normalized.isEmpty()) {
            return null;
        }
        try {
            BigDecimal value = new BigDecimal(normalized);
            return value.signum() == 0 ? null : value.abs();
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private BankStatementTransactionStatus statusOf(String text) {
        if (text == null) {
            return BankStatementTransactionStatus.failed;
        }
        return switch (text) {
            case "正常", "交易成功", "成功" -> BankStatementTransactionStatus.successful;
            case "退汇" -> BankStatementTransactionStatus.returned;
            default -> BankStatementTransactionStatus.failed;
        };
    }

    // 原始行完整保留，用于证据追溯（UC-13-01 §7.2）。
    private String rawContentOf(Row row, DataFormatter formatter) {
        StringBuilder builder = new StringBuilder();
        for (int index = 0; index < row.getLastCellNum(); index++) {
            if (index > 0) {
                builder.append(" | ");
            }
            String value = textAt(row, index, formatter);
            builder.append(value == null ? "" : value);
        }
        return builder.toString();
    }
}
