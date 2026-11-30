package rmb.app.bootstrap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.stereotype.Component;

import rmb.domain.external.TaxVerifyFixtureDAO;

/**
 * 税务验真桩的宽松开关（联调 / 演示环境用）。
 *
 * 真实验真在外部税务平台；桩的实现是「按票号查预置结论，未预置即不通过」。
 * 打开本开关后播种一条通配结论 {@code '*'}，于是未预置的票号也判为通过——
 * 负向用例仍可显式预置某个票号为不通过，精确结论优先于通配。
 *
 * 默认关闭：生产必须关闭，否则等于关掉验真这道门。
 */
@Component
public class TaxVerifyLenientBootstrap implements CommandLineRunner {

    public static final String WILDCARD = "*";

    private static final Logger log = LoggerFactory.getLogger(TaxVerifyLenientBootstrap.class);

    @Value("${app.evidence.tax-verify.lenient:false}")
    private boolean lenient;

    private final TaxVerifyFixtureDAO taxVerifyDAO;

    public TaxVerifyLenientBootstrap(TaxVerifyFixtureDAO taxVerifyDAO) {
        this.taxVerifyDAO = taxVerifyDAO;
    }

    @Override
    public void run(String... args) {
        if (!lenient) {
            return;
        }
        if (taxVerifyDAO.findByInvoiceNo(WILDCARD) == null) {
            taxVerifyDAO.create(WILDCARD, true);
            log.warn("税务验真桩已放宽：未预置的票号一律判为通过（app.evidence.tax-verify.lenient=true）。仅限联调与演示环境");
        }
    }
}
