package rmb.app.dev;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountService;
import rmb.domain.accessctl.PasswordPolicy;

// 开发种子：仅非 prod 环境。admin 账号不存在时建档并重置随机初始密码，
// 密码一次性打印到控制台（模拟线下发放），不落任何硬编码凭据。
@Component
@Profile("!prod")
public class DevSeed implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(DevSeed.class);

    private final AccountService accountService;

    public DevSeed(AccountService accountService) {
        this.accountService = accountService;
    }

    @Override
    @Transactional
    public void run(String... args) {
        if (accountService.findByAccountId("admin") != null) {
            log.info("dev 种子：admin 账号已存在，跳过");
            return;
        }
        Account admin = accountService.provisionAccount("admin");
        String initial = PasswordPolicy.randomInitialPassword();
        accountService.resetPassword(admin, initial);
        log.warn("dev 种子：admin 初始密码（仅本次打印，登录后须修改）：{}", initial);
    }
}