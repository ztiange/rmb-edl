package rmb.app.evidence;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import rmb.domain.evidence.CompanyRegistration;
import rmb.domain.evidence.CompanyRegistrationDAO;

// 公司开票信息只读查询（UC-16-01 §3）：员工开票时需要按公司抬头与税号填写，
// 收票与报销提交也以同一份登记资料校验主体。本页不提供维护入口，
// 登记资料仍由部署配置经 CompanyRegistrationBootstrap 初始化。
@RestController
@RequestMapping("/api/evidence/company")
public class CompanyInfoController {

    public record CompanyInfoDto(boolean configured, String fullName, String taxpayerNo) {
    }

    @Autowired
    private CompanyRegistrationDAO companyDAO;

    @GetMapping
    @Transactional(readOnly = true)
    public CompanyInfoDto current() {
        CompanyRegistration company = companyDAO.currentCompany();
        return new CompanyInfoDto(company != null,
                company == null ? null : company.getFullName(),
                company == null ? null : company.getTaxpayerNo());
    }
}
