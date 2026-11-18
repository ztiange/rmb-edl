package rmb.domain.evidence.port;

import java.math.BigDecimal;
import java.util.Date;

// 税务验真平台端口：按发票代码＋号码＋开票日期＋金额查验。
// 权威在外部平台，本模块只取判定。
public interface TaxVerifyPort {

    // 返回 true＝验真通过；false＝验真未通过（被拒留痕，可纠正重验）。
    Boolean verify(String invoiceCode, String invoiceNo, Date issuedAt, BigDecimal amount);
}
