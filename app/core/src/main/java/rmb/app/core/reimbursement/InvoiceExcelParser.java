package rmb.app.core.reimbursement;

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
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.springframework.stereotype.Component;

import rmb.domain.evidence.InvoiceIntakeRow;

/**
 * 发票记录清单解析（UC-16-01 V7、REV-EXP-59）：单 sheet Excel，首个含发票列的表格行为表头。
 *
 * 解析只回答「文件里的行是什么」：日期或金额不可读记为该行的 parseError，缺列整个文件拒绝。
 * 字段口径的业务判定（号码必填、金额为正、购买方与公司登记一致、查重）在模型里，这里不重复。
 */
@Component
public class InvoiceExcelParser {

    public record ParsedFile(int headerRowNo, List<InvoiceIntakeRow> rows) {
    }

    public static class InvoiceFileException extends RuntimeException {
        public InvoiceFileException(String message) {
            super(message);
        }
    }

    private static final String COL_NO = "发票号码";
    private static final String COL_CODE = "发票代码";
    private static final String COL_DATE = "开票日期";
    private static final String COL_AMOUNT = "价税合计";
    private static final String COL_BUYER_NAME = "购买方名称";
    private static final String[] COL_BUYER_TAX = { "购买方纳税人识别号", "购买方税号", "购买方识别号" };

    public ParsedFile parse(InputStream input) {
        try (Workbook workbook = WorkbookFactory.create(input)) {
            if (workbook.getNumberOfSheets() == 0) {
                throw new InvoiceFileException("发票记录没有工作表");
            }
            Sheet sheet = workbook.getSheetAt(0);
            DataFormatter formatter = new DataFormatter();
            int headerRowNo = findHeaderRow(sheet, formatter);
            Map<String, Integer> columns = headerColumns(sheet.getRow(headerRowNo), formatter);
            String buyerTaxColumn = buyerTaxColumnOf(columns);
            List<InvoiceIntakeRow> rows = new ArrayList<>();
            for (int index = headerRowNo + 1; index <= sheet.getLastRowNum(); index++) {
                Row row = sheet.getRow(index);
                if (isBlankRow(row, formatter)) {
                    continue;
                }
                rows.add(toRow(row, index + 1, columns, buyerTaxColumn, formatter));
            }
            return new ParsedFile(headerRowNo + 1, rows);
        } catch (IOException | InvalidFormatException e) {
            throw new InvoiceFileException("发票记录无法读取：" + e.getMessage());
        } catch (InvoiceFileException e) {
            throw e;
        } catch (RuntimeException e) {
            throw new InvoiceFileException("发票记录无法读取：" + e.getMessage());
        }
    }

    // 表头行：前 20 行里同时含发票号码、开票日期、价税合计与购买方名称的那一行。
    private int findHeaderRow(Sheet sheet, DataFormatter formatter) {
        int limit = Math.min(sheet.getLastRowNum(), 19);
        for (int index = 0; index <= limit; index++) {
            Map<String, Integer> columns = headerColumns(sheet.getRow(index), formatter);
            if (columns.containsKey(COL_NO) && columns.containsKey(COL_DATE)
                    && columns.containsKey(COL_AMOUNT) && columns.containsKey(COL_BUYER_NAME)) {
                return index;
            }
        }
        throw new InvoiceFileException("发票记录缺少表头（需要发票号码、开票日期、价税合计与购买方名称列）");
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

    private String buyerTaxColumnOf(Map<String, Integer> columns) {
        for (String title : COL_BUYER_TAX) {
            if (columns.containsKey(title)) {
                return title;
            }
        }
        throw new InvoiceFileException("发票记录缺少购买方纳税人识别号列（购买方税号）");
    }

    private InvoiceIntakeRow toRow(Row row, int rowNo, Map<String, Integer> columns, String buyerTaxColumn,
            DataFormatter formatter) {
        InvoiceIntakeRow result = new InvoiceIntakeRow();
        result.setRowNo(rowNo);
        result.setInvoiceNo(textAt(row, columns.get(COL_NO), formatter));
        result.setInvoiceCode(textAt(row, columns.get(COL_CODE), formatter));
        result.setBuyerName(textAt(row, columns.get(COL_BUYER_NAME), formatter));
        result.setBuyerTaxpayerNo(textAt(row, columns.get(buyerTaxColumn), formatter));

        String dateText = textAt(row, columns.get(COL_DATE), formatter);
        result.setIssuedAt(issuedAtOf(row, columns.get(COL_DATE), dateText));
        if (dateText != null && result.getIssuedAt() == null) {
            result.setParseError("开票日期不可读");
        }

        String amountText = textAt(row, columns.get(COL_AMOUNT), formatter);
        result.setFaceAmount(amountOf(amountText));
        if (amountText != null && result.getFaceAmount() == null && result.getParseError() == null) {
            result.setParseError("价税合计不可读");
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

    // 数字格按原值取文本：号码、代码是长数字，DataFormatter 在常规格式下可能给出科学计数法。
    private String textAt(Row row, Integer index, DataFormatter formatter) {
        if (row == null || index == null) {
            return null;
        }
        Cell cell = row.getCell(index, Row.MissingCellPolicy.RETURN_BLANK_AS_NULL);
        if (cell == null) {
            return null;
        }
        if (cell.getCellType() == Cell.CELL_TYPE_NUMERIC && !DateUtil.isCellDateFormatted(cell)) {
            return BigDecimal.valueOf(cell.getNumericCellValue()).stripTrailingZeros().toPlainString();
        }
        String value = formatter.formatCellValue(cell);
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    // 日期列可能是日期单元格，也可能是 2026-11-03 / 2026/11/3 / 20261103 这类文本。
    private Date issuedAtOf(Row row, Integer index, String text) {
        Cell cell = row == null || index == null ? null : row.getCell(index, Row.MissingCellPolicy.RETURN_BLANK_AS_NULL);
        if (cell != null && cell.getCellType() == Cell.CELL_TYPE_NUMERIC && DateUtil.isCellDateFormatted(cell)) {
            return cell.getDateCellValue();
        }
        if (text == null) {
            return null;
        }
        String normalized = text.trim();
        if (normalized.matches("\\d{8}")) {
            return parseDate("yyyyMMdd", normalized);
        }
        if (normalized.matches("\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}")) {
            return parseDate("yyyy-M-d", normalized.replaceAll("[/.]", "-"));
        }
        return null;
    }

    private Date parseDate(String pattern, String value) {
        try {
            SimpleDateFormat format = new SimpleDateFormat(pattern);
            format.setLenient(false);
            return format.parse(value);
        } catch (ParseException e) {
            return null;
        }
    }

    // 金额列可能带千分位；非正数交给模型判（「票面金额必须为正」）。
    private BigDecimal amountOf(String text) {
        if (text == null) {
            return null;
        }
        String normalized = text.replace(",", "").replace(" ", "");
        if (normalized.isEmpty()) {
            return null;
        }
        try {
            return new BigDecimal(normalized);
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
