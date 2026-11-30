package rmb.agent.evidence;

import java.time.Instant;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import rmb.agent.channel.Facts;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.domain.evidence.CompanyRegistration;
import rmb.domain.evidence.CompanyRegistrationDAO;

/**
 * 公司登记事实（UC-16-01 §3）：发票抬头与纳税人识别号。
 *
 * 员工开票时要按公司抬头与税号填写，所以这条事实必须能单独查到，
 * 而不是只能从「直报填报的 options」里顺带看到。它不是个人数据、也不区分角色，
 * 因此只要求登录 + 只读令牌，不挂业务权限码。
 *
 * 未登记时返回 {@code configured=false} 而不是报错：那时收票与提交都会被拒，
 * 助手应当如实说明「公司登记未配置」，而不是猜一个抬头。
 */
@RestController
@RequestMapping("/api/agent/company")
public class CompanyController {

    @Autowired
    private CompanyRegistrationDAO companyDAO;

    @GetMapping
    @RequiresAgentScope(AgentScopes.READ)
    @Transactional(readOnly = true)
    public Facts.Company company() {
        CompanyRegistration company = companyDAO.currentCompany();
        return new Facts.Company(Instant.now().toString(), company != null,
                company == null ? null : company.getFullName(),
                company == null ? null : company.getTaxpayerNo());
    }
}
