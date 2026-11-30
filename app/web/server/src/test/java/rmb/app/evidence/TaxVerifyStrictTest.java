package rmb.app.evidence;

import static org.junit.jupiter.api.Assertions.assertFalse;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import rmb.app.WebApplication;
import rmb.domain.evidence.port.TaxVerifyPort;

/**
 * 默认（生产）口径：未预置的票号一律判为不通过，宽松开关必须是显式打开的。
 */
@SpringBootTest(classes = WebApplication.class, properties = {
        "db.url=jdbc:hsqldb:mem=rmb-tax-strict;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.dev.seed=false"
})
class TaxVerifyStrictTest {

    @Autowired
    private TaxVerifyPort taxVerifyPort;

    @Test
    void rejectsUnseededInvoiceByDefault() {
        assertFalse(taxVerifyPort.verify("0443", "ANY-REAL-INVOICE-001", new java.util.Date(), null));
    }
}
