package rmb.app.accessctl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.stream.StreamSupport;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

import rmb.app.auth.Permissions;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountService;
import rmb.domain.accessctl.RbacService;

// 首启数据初始化守护（Q1 裁决：权限点目录与权限管理员角色由 SeedAccessControl upgrade 登记）：
// 1) upgrade 在应用上下文刷新时真的执行并把码写进库；2) 代码常量与库存目录不漂移；
// 3) 绑定幂等，且只给被绑定的账号授权（不产生隐式特权）。
// 内存库必须用 DB_CLOSE_DELAY=-1：DriverManagerDataSource 每次请求都开/关连接，
// 若用 shutdown=true，建表连接一关闭库就销毁，随后 upgrade 查不到 upsystemupdatestatus。
@SpringBootTest(
        properties = {
                "db.url=jdbc:hsqldb:mem:rmb-app-permission-test;DB_CLOSE_DELAY=-1",
                "db.ddl=create"
        })
@Transactional
class AppPermissionCatalogTest {

    @Autowired
    private AccountService accountService;

    @Autowired
    private RbacService rbacService;

    @Autowired
    private AccessCatalogService catalogService;

    @Test
    void catalogCodesDeclaredInAppExistInDatabase() {
        // 1. upgrade 已把代码声明的每个权限点登记入库（无漂移）
        assertNotNull(rbacService.findAction(Permissions.ACCESSCTL, Permissions.CONFIGURE));
        assertNotNull(rbacService.findAction(Permissions.ACCESSCTL, Permissions.MANAGE_ACCOUNT));
        assertNotNull(rbacService.findAction(Permissions.ACCESSCTL, Permissions.BIND_IDENTITY));
        assertNotNull(rbacService.findAction(Permissions.ORGANIZATION, Permissions.MANAGE_EMPLOYEE));
        assertNotNull(rbacService.findAction(Permissions.AUTHORDER, Permissions.REGISTER_DIRECT));

        // 2. 动作码与库内码完全一致
        assertEquals(Permissions.CONFIGURE,
                rbacService.findAction(Permissions.ACCESSCTL, Permissions.CONFIGURE).getCode());
    }

    @Test
    void bootstrapBindsPermissionAdminRoleOnlyToNamedAccount() {
        // 1. 建立一个已完成首改的正常账号（不依赖 dev 种子时序）
        String adminId = "catalog-admin-test";
        Account admin = accountService.provisionAccount(adminId);
        accountService.resetPassword(admin, "TempPass#123");
        accountService.changePassword(admin, "TempPass#123", "AdminPass#123");
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(admin, Permissions.ACCESSCTL, Permissions.CONFIGURE)));

        // 2. 绑定权限管理员角色 → 获得目录配置能力
        assertTrue(Boolean.TRUE.equals(catalogService.bootstrapAdmin(adminId)));
        assertTrue(Boolean.TRUE.equals(
                accountService.isAllowed(admin, Permissions.ACCESSCTL, Permissions.CONFIGURE)));
        assertTrue(Boolean.TRUE.equals(
                accountService.isAllowed(admin, Permissions.ACCESSCTL, Permissions.BIND_IDENTITY)));

        // 3. 重复绑定不产生第二条角色分配
        assertTrue(Boolean.TRUE.equals(catalogService.bootstrapAdmin(adminId)));
        assertEquals(1, countRoles(adminId));

        // 4. 新开通且未绑定的账号不获得任何访问控制能力（无隐式特权）
        Account staff = accountService.provisionAccount("catalog-staff-test");
        accountService.resetPassword(staff, "TempPass#123");
        accountService.changePassword(staff, "TempPass#123", "StaffPass#123");
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(staff, Permissions.ACCESSCTL, Permissions.CONFIGURE)));
        assertEquals(0, countRoles("catalog-staff-test"));
    }

    @Test
    void organizationAdminRoleCoversEmployeeManagementOnly() {
        // 1. 准备：一个正常账号
        String accountId = "catalog-org-admin-test";
        Account account = accountService.provisionAccount(accountId);
        accountService.resetPassword(account, "TempPass#123");
        accountService.changePassword(account, "TempPass#123", "AdminPass#123");

        // 2. 绑定组织管理员角色 → 获得员工档案管理能力（REV-ORG-03）
        assertTrue(Boolean.TRUE.equals(catalogService.bootstrapOrganizationAdmin(accountId)));
        assertTrue(Boolean.TRUE.equals(
                accountService.isAllowed(account, Permissions.ORGANIZATION, Permissions.MANAGE_EMPLOYEE)));

        // 3. 不连带获得访问控制或账号管理能力（职责不混装）
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(account, Permissions.ACCESSCTL, Permissions.CONFIGURE)));
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(account, Permissions.ACCESSCTL, Permissions.MANAGE_ACCOUNT)));
    }

    // 报销经办角色只覆盖直报登记（UC-01-02）：不连带账号、角色配置或员工档案管理（职责不混装）。
    @Test
    void expenseClaimantRoleCoversDirectRegistrationOnly() {
        // 1. 准备：一个正常账号
        String accountId = "catalog-claimant-test";
        Account account = accountService.provisionAccount(accountId);
        accountService.resetPassword(account, "TempPass#123");
        accountService.changePassword(account, "TempPass#123", "ClaimantPass#123");

        // 2. 绑定报销经办角色 → 获得直报登记能力
        assertTrue(Boolean.TRUE.equals(catalogService.bootstrapExpenseClaimant(accountId)));
        assertTrue(Boolean.TRUE.equals(
                accountService.isAllowed(account, Permissions.AUTHORDER, Permissions.REGISTER_DIRECT)));

        // 3. 不连带其他模块能力
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(account, Permissions.ORGANIZATION, Permissions.MANAGE_EMPLOYEE)));
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(account, Permissions.ACCESSCTL, Permissions.MANAGE_ACCOUNT)));

        // 4. 重复绑定不产生第二条角色分配
        assertTrue(Boolean.TRUE.equals(catalogService.bootstrapExpenseClaimant(accountId)));
        assertEquals(1, countRoles(accountId));
    }

    private long countRoles(String accountId) {
        return StreamSupport.stream(rbacService.getRolesForAccount(accountId).spliterator(), false).count();
    }
}
