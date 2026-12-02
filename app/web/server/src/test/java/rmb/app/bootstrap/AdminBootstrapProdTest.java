package rmb.app.bootstrap;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.annotation.Transactional;

import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.accessctl.PasswordPolicy;

// 生产口径的受控首启引导（Q1 裁决、REV-AC-10）：
// 缺初始密码宁可起不来，也不留下一个谁都登不进、也没有明文密码的库。
//
// 用 app.channel=agent 让启动引导不执行（只有页面通道负责引导），这样上下文能正常起来，
// 再手动触发 AdminProvisioner 去验证各个分支——包括「拒绝启动」那条，否则它会拖垮整个上下文。
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem=rmb-admin-bootstrap-prod;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.channel=agent",
        // 生产口径：必须显式提供初始密码（application-prod.properties 的取值）
        "app.admin.require-initial-password=true"
})
@Transactional
class AdminBootstrapProdTest {

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private AdminProvisioner provisioner;

    // 生产缺密码：拒绝引导，且不落半个账号
    @Test
    void refusesToProvisionInsteadOfLeavingAnUnusableDatabase() {
        assertThrows(IllegalStateException.class, () -> provisioner.ensureAdminAccount());
        assertNull(accountDAO.findByAccountId("admin"), "拒绝引导时不应留下账号");
    }

    // 生产提供密码：与开发同一段引导，账号同样要求首登改密
    @Test
    void provisionsAdminWithProvidedPassword() {
        ReflectionTestUtils.setField(provisioner, "initialPassword", "ProdPass2026");
        provisioner.ensureAdminAccount();

        Account admin = accountDAO.findByAccountId("admin");
        assertNotNull(admin);
        assertTrue(Boolean.TRUE.equals(admin.isPasswordChangeRequired()), "首启创建的账号必须要求首登改密");
        assertTrue(PasswordPolicy.matches("ProdPass2026", admin.getPasswordHash()), "初始密码应取自配置");
    }

    // 弱密码不接受：与页面改密同一强度口径
    @Test
    void rejectsWeakPassword() {
        ReflectionTestUtils.setField(provisioner, "initialPassword", "short");
        assertThrows(IllegalStateException.class, () -> provisioner.ensureAdminAccount());
        assertNull(accountDAO.findByAccountId("admin"));
    }

    // 账号已存在时跳过建档，不因缺少配置而失败（否则每次重启都要带密码）
    @Test
    void skipsWhenAdminAlreadyExists() {
        ReflectionTestUtils.setField(provisioner, "initialPassword", "ProdPass2026");
        provisioner.ensureAdminAccount();
        String hash = accountDAO.findByAccountId("admin").getPasswordHash();

        ReflectionTestUtils.setField(provisioner, "initialPassword", "");
        provisioner.ensureAdminAccount();

        assertEquals(hash, accountDAO.findByAccountId("admin").getPasswordHash(), "已存在时不应改动密码");
    }
}
