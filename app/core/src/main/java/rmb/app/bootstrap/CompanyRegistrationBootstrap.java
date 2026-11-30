package rmb.app.bootstrap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import rmb.domain.evidence.CompanyRegistration;
import rmb.domain.evidence.CompanyRegistrationDAO;

// 公司登记前置配置（UC-16-01 §3）：本期单法人，库中唯一记录即本公司主体。
// 与公司账户清单同属部署配置；未配置时收票与提交给出明确拒绝，不隐式创建默认抬头。
@Component
public class CompanyRegistrationBootstrap implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(CompanyRegistrationBootstrap.class);

    @Autowired
    private CompanyRegistrationDAO companyDAO;

    @Value("${app.evidence.company-name:}")
    private String companyName;

    @Value("${app.evidence.company-taxpayer-no:}")
    private String companyTaxpayerNo;

    @Override
    @Transactional
    public void run(String... args) {
        if (companyName == null || companyName.isBlank()
                || companyTaxpayerNo == null || companyTaxpayerNo.isBlank()) {
            log.info("公司登记未配置（app.evidence.company-name / company-taxpayer-no），收票与提交将被拒绝");
            return;
        }
        CompanyRegistration current = companyDAO.currentCompany();
        if (current == null) {
            companyDAO.create(companyName.trim(), companyTaxpayerNo.trim());
            log.info("公司登记已初始化：{}（{}）", companyName.trim(), companyTaxpayerNo.trim());
        }
    }
}
