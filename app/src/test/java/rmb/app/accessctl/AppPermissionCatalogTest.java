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
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.DutyConfigurationService;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeService;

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

    @Autowired
    private EmployeeService employeeService;

    @Autowired
    private DutyConfigurationService dutyService;

    @Test
    void catalogCodesDeclaredInAppExistInDatabase() {
        // 1. upgrade 已把代码声明的每个权限点登记入库（无漂移）
        assertNotNull(rbacService.findAction(Permissions.ACCESSCTL, Permissions.CONFIGURE));
        assertNotNull(rbacService.findAction(Permissions.ACCESSCTL, Permissions.MANAGE_ACCOUNT));
        assertNotNull(rbacService.findAction(Permissions.ACCESSCTL, Permissions.BIND_IDENTITY));
        assertNotNull(rbacService.findAction(Permissions.ORGANIZATION, Permissions.MANAGE_EMPLOYEE));
        assertNotNull(rbacService.findAction(Permissions.AUTHORDER, Permissions.REGISTER_DIRECT));
        // 步骤 5 新增：申请、审批、资金办理与职责配置各自独立（UC-01-01、UC-11-05）
        assertNotNull(rbacService.findAction(Permissions.AUTHORDER, Permissions.APPLY_ADVANCE));
        assertNotNull(rbacService.findAction(Permissions.AUTHORDER, Permissions.APPROVE_ADVANCE));
        assertNotNull(rbacService.findAction(Permissions.FUNDEXECUTION, Permissions.HANDLE_ARRANGEMENT));
        assertNotNull(rbacService.findAction(Permissions.DUTY, Permissions.CONFIGURE_DUTY));
        // 步骤 12 新增：备用金结清本人发起与财务代发起分开授权（UC-01-03）
        assertNotNull(rbacService.findAction(Permissions.AUTHORDER, Permissions.SETTLE_ADVANCE));
        assertNotNull(rbacService.findAction(Permissions.AUTHORDER, Permissions.SETTLE_ADVANCE_ANY));
        // 直报填报归 module-02（UC-02-03、REV-EXP-46）；报销审批与填报分开授权（REV-EXP-47）
        assertNotNull(rbacService.findAction(Permissions.REIMBURSEMENT, Permissions.FILE_DIRECT));
        assertNotNull(rbacService.findAction(Permissions.REIMBURSEMENT, Permissions.APPROVE_FILING));
        // 备用金填报归 module-02（UC-02-02 步骤 1–4、V11）：与直报填报分开授权
        assertNotNull(rbacService.findAction(Permissions.REIMBURSEMENT, Permissions.FILE_ADVANCE));
        // 解除资金匹配（UC-13-02 V7）：与办理安排分开授权
        assertNotNull(rbacService.findAction(Permissions.FUNDEXECUTION, Permissions.RELEASE_MATCH));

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

    // 报销经办角色覆盖直报填报与备用金申请（UC-01-02 并入 UC-02-03、UC-01-01）：
    // 不连带账号、角色配置或员工档案管理（职责不混装）。
    @Test
    void expenseClaimantRoleCoversDirectFilingOnly() {
        // 1. 准备：一个正常账号
        String accountId = "catalog-claimant-test";
        Account account = accountService.provisionAccount(accountId);
        accountService.resetPassword(account, "TempPass#123");
        accountService.changePassword(account, "TempPass#123", "ClaimantPass#123");

        // 2. 绑定报销经办角色 → 获得直报填报与本人备用金结清能力（REV-EXP-46、UC-01-03）
        assertTrue(Boolean.TRUE.equals(catalogService.bootstrapExpenseClaimant(accountId)));
        assertTrue(Boolean.TRUE.equals(
                accountService.isAllowed(account, Permissions.REIMBURSEMENT, Permissions.FILE_DIRECT)));
        assertTrue(Boolean.TRUE.equals(
                accountService.isAllowed(account, Permissions.REIMBURSEMENT, Permissions.FILE_ADVANCE)));
        assertTrue(Boolean.TRUE.equals(
                accountService.isAllowed(account, Permissions.AUTHORDER, Permissions.SETTLE_ADVANCE)));
        // 本人发起不等于可代他人发起
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(account, Permissions.AUTHORDER, Permissions.SETTLE_ADVANCE_ANY)));

        // 3. 不连带其他模块能力
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(account, Permissions.ORGANIZATION, Permissions.MANAGE_EMPLOYEE)));
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(account, Permissions.ACCESSCTL, Permissions.MANAGE_ACCOUNT)));

        // 4. 重复绑定不产生第二条角色分配
        assertTrue(Boolean.TRUE.equals(catalogService.bootstrapExpenseClaimant(accountId)));
        assertEquals(1, countRoles(accountId));
    }

    // 备用金相关角色各自只覆盖本职能力（UC-01-01、REV-ORG-08）：职责指定不代授权。
    @Test
    void advanceRolesAreScopedAndDutyAssignmentGrantsNoPermission() {
        // 1. 费用审批人：只能审批，不能自己申请、不能办理资金安排
        String approverId = "catalog-approver-test";
        Account approver = normalAccount(approverId);
        assertTrue(Boolean.TRUE.equals(catalogService.bootstrapExpenseApprover(approverId)));
        assertTrue(Boolean.TRUE.equals(
                accountService.isAllowed(approver, Permissions.AUTHORDER, Permissions.APPROVE_ADVANCE)));
        assertTrue(Boolean.TRUE.equals(
                accountService.isAllowed(approver, Permissions.REIMBURSEMENT, Permissions.APPROVE_FILING)));
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(approver, Permissions.AUTHORDER, Permissions.APPLY_ADVANCE)));
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(approver, Permissions.REIMBURSEMENT, Permissions.FILE_DIRECT)));
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(approver, Permissions.REIMBURSEMENT, Permissions.FILE_ADVANCE)));
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(approver, Permissions.FUNDEXECUTION, Permissions.HANDLE_ARRANGEMENT)));
        // 财务可代借款人发起结清并查看全部借款，但不代为声明退款办理（UC-01-03 步骤 5）
        assertTrue(Boolean.TRUE.equals(
                accountService.isAllowed(approver, Permissions.AUTHORDER, Permissions.SETTLE_ADVANCE_ANY)));

        // 2. 出纳：只能承接资金安排，不能审批或申请
        String cashierId = "catalog-cashier-test";
        Account cashier = normalAccount(cashierId);
        assertTrue(Boolean.TRUE.equals(catalogService.bootstrapCashier(cashierId)));
        assertTrue(Boolean.TRUE.equals(
                accountService.isAllowed(cashier, Permissions.FUNDEXECUTION, Permissions.HANDLE_ARRANGEMENT)));
        assertTrue(Boolean.TRUE.equals(
                accountService.isAllowed(cashier, Permissions.FUNDEXECUTION, Permissions.RELEASE_MATCH)));
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(cashier, Permissions.AUTHORDER, Permissions.APPROVE_ADVANCE)));

        // 3. 流程职责管理员：只能配置职责，不获得任何业务办理权限
        String dutyAdminId = "catalog-duty-admin-test";
        Account dutyAdmin = normalAccount(dutyAdminId);
        assertTrue(Boolean.TRUE.equals(catalogService.bootstrapDutyAdmin(dutyAdminId)));
        assertTrue(Boolean.TRUE.equals(
                accountService.isAllowed(dutyAdmin, Permissions.DUTY, Permissions.CONFIGURE_DUTY)));
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(dutyAdmin, Permissions.AUTHORDER, Permissions.APPROVE_ADVANCE)));
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(dutyAdmin, Permissions.FUNDEXECUTION, Permissions.HANDLE_ARRANGEMENT)));

        // 4. 被指定为财务审批人不等于获得审批权：权限仍只能由角色授予
        Employee employee = employeeService.createEmployee("E-CATALOG-DUTY", "职责候选人", null, null);
        dutyService.assign(DutyCode.financeApproval, employee.getEmployeeId());
        assertEquals(employee.getId(), dutyService.assigneeOf(DutyCode.financeApproval).getId());
        Account employeeAccount = accountService.findByAccountId("E-CATALOG-DUTY");
        assertFalse(Boolean.TRUE.equals(
                accountService.isAllowed(employeeAccount, Permissions.AUTHORDER, Permissions.APPROVE_ADVANCE)));
    }

    private Account normalAccount(String accountId) {
        Account account = accountService.provisionAccount(accountId);
        accountService.resetPassword(account, "TempPass#123");
        accountService.changePassword(account, "TempPass#123", "FinalPass#123");
        return account;
    }

    private long countRoles(String accountId) {
        return StreamSupport.stream(rbacService.getRolesForAccount(accountId).spliterator(), false).count();
    }
}
