package rmb.app.evidence;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import rmb.app.WebApplication;
import rmb.domain.evidence.port.TaxVerifyPort;
import rmb.domain.external.TaxVerifyFixtureDAO;

/**
 * 税务验真桩的宽松开关（联调 / 演示环境）。
 *
 * 打开后未预置的票号也判为通过；但精确预置仍优先——把一个票号显式钉成不通过，
 * 负向用例照样能复现。生产必须关闭这个开关。
 */
@SpringBootTest(classes = WebApplication.class, properties = {
        "db.url=jdbc:hsqldb:mem=rmb-tax-lenient;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.dev.seed=false",
        "app.evidence.tax-verify.lenient=true"
})
class TaxVerifyLenientTest {

    @Autowired
    private TaxVerifyPort taxVerifyPort;

    @Autowired
    private TaxVerifyFixtureDAO taxVerifyDAO;

    // 未预置的票号：宽松模式下判为通过，联调不必逐个播种
    @Test
    void admitsUnseededInvoiceWhenLenient() {
        assertTrue(taxVerifyPort.verify("0443", "ANY-REAL-INVOICE-001", new java.util.Date(), null));
    }

    // 精确预置优先：显式钉成不通过时，宽松模式也拒绝
    @Test
    void keepsExplicitRejectionWhenLenient() {
        taxVerifyDAO.create("REJECTED-0001", false);
        assertFalse(taxVerifyPort.verify("0443", "REJECTED-0001", new java.util.Date(), null));
    }
}
