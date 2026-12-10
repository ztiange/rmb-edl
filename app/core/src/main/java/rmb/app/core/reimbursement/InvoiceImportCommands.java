package rmb.app.core.reimbursement;

import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.domain.evidence.InvoiceIntakeBatch;
import rmb.domain.evidence.InvoiceIntakePreviewRow;
import rmb.domain.evidence.InvoiceIntakeRow;
import rmb.domain.organization.Employee;
import rmb.domain.reimbursement.integration.InvoiceReceiptService;

/**
 * 发票记录批量导入的编排（UC-16-01 V7、REV-EXP-59）：页面通道与助手通道共用。
 *
 * 两个通道都收文件：解析由 {@link InvoiceExcelParser} 在应用层做，行来自文件而不是模型转写。
 * 试算只逐行分类、不落库；导入整批原子——任一行异常整批拒绝并留批次，重复行只跳过计数。
 */
@Component
public class InvoiceImportCommands {

    @Autowired
    private InvoiceReceiptService receiptService;

    public List<InvoiceIntakePreviewRow> preview(List<InvoiceIntakeRow> rows) {
        return receiptService.previewIntake(rows);
    }

    public InvoiceIntakeBatch importRows(String fileName, Employee employee, List<InvoiceIntakeRow> rows) {
        String name = fileName == null || fileName.trim().isEmpty() ? "未命名发票记录" : fileName.trim();
        return receiptService.importIntake(employee, name, rows);
    }
}
