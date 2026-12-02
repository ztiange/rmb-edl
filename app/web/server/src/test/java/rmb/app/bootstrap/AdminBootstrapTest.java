package rmb.app.bootstrap;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;

// 首个管理员的受控首启引导（Q1 裁决、REV-AC-10）：开发环境
// 1) 账号由启动引导建立，不再依赖开发种子（页面通道启动即已执行，本类直接断言启动后的事实）；
// 2) 只持管理侧权限点、不绑员工流程身份；3) 幂等。
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem=rmb-admin-bootstrap-dev;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.channel=web"
})
@Transactional
class AdminBootstrapTest {

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private AdminProvisioner provisioner;

    // 启动引导后：账号存在、待首改、只持管理侧 5 项、无员工流程身份
    @Test
    void bootCreatesAdminWithManagementPermissionsOnly() {
        // 1. 页面通道启动已经完成引导，不需要测试再触发
        Account admin = accountDAO.findByAccountId("admin");
        assertNotNull(admin, "页面通道启动应建立管理员账号");

        // 2. 待首改：初始密码是临时密码
        assertTrue(Boolean.TRUE.equals(admin.isPasswordChangeRequired()), "首启创建的账号必须要求首登改密");

        // 3. 恰好持有管理侧 5 项，一项业务都没有
        List<String> permissions = AdminPermissionAssertions.permissionsOf(admin);
        assertEquals(AdminPermissionAssertions.MANAGEMENT_PERMISSIONS.size(), permissions.size(),
                "管理员权限点数量不符：" + permissions);
        assertTrue(permissions.containsAll(AdminPermissionAssertions.MANAGEMENT_PERMISSIONS),
                "缺少管理侧权限点：" + permissions);
        for (String business : AdminPermissionAssertions.BUSINESS_PERMISSIONS) {
            assertFalse(permissions.contains(business), "管理员不应持有业务权限点 " + business);
        }

        // 4. 不绑员工流程身份：业务端点因此返回 EMPLOYEE_IDENTITY_REQUIRED，是设计而非缺陷
        assertNull(admin.getAccountability(), "管理员不应绑定员工流程身份");
    }

    // 幂等：重复执行不重置密码、不重复建账号
    @Test
    void isIdempotentAndKeepsPassword() {
        Account admin = accountDAO.findByAccountId("admin");
        admin.resetToTemporaryPassword("SeedPass123");
        admin.changeOwnPassword("SeedPass123", "SeedPass123");
        String hash = admin.getPasswordHash();

        provisioner.ensureAdminAccount();

        Account again = accountDAO.findByAccountId("admin");
        assertEquals(hash, again.getPasswordHash(), "重复引导不应改写既有密码");
        assertFalse(Boolean.TRUE.equals(again.isPasswordChangeRequired()));
    }
}
