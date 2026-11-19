package rmb.app.dev;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountService;
import rmb.domain.accessctl.PasswordPolicy;
import rmb.domain.external.CostCenterFixtureDAO;
import rmb.domain.external.EmployeeCostCenterAssignmentFixtureDAO;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.organization.EmployeeService;

// 开发种子：仅非 prod 环境。admin 账号不存在时建档并重置随机初始密码，
// 密码一次性打印到控制台（模拟线下发放），不落任何硬编码凭据。
// 权限点目录与「权限管理员」角色由 SeedAccessControl upgrade 登记，
// 本类只做账号与角色的绑定（data 初始化归 upgrade，见 Q1 裁决）。
// 员工档案与收款账户是 Q4 裁决的开发桩；费用归属来自外部成本中心系统桩（REV-ORG-05）。
@Component
@Profile("!prod")
public class DevSeed implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(DevSeed.class);

    // 开发桩工号：报销申请需要业务身份与收款账户，prod 环境不播种
    private static final String SEED_EMPLOYEE_ID = "E1001";

    // 开发桩员工登录密码：仅供联调首次登录，账号仍为待首改，登录后须改密（UC-11-01、REV-ORG-07）
    private static final String DEV_EMPLOYEE_PASSWORD = "E1001dev1";

    // 开发桩成本中心：与员工可选关系一样来自外部系统桩，本系统不维护主数据（REV-ORG-05）
    private static final String SEED_COST_CENTER = "CC-RD-PLATFORM";
    private static final String SEED_COST_CENTER_NAME = "研发中心-平台组";

    private final AccountService accountService;

    private final AccessCatalogService catalogService;

    private final EmployeeService employeeService;

    private final EmployeeDAO employeeDAO;

    private final CostCenterFixtureDAO costCenterDAO;

    private final EmployeeCostCenterAssignmentFixtureDAO costCenterAssignmentDAO;

    public DevSeed(AccountService accountService, AccessCatalogService catalogService,
            EmployeeService employeeService, EmployeeDAO employeeDAO, CostCenterFixtureDAO costCenterDAO,
            EmployeeCostCenterAssignmentFixtureDAO costCenterAssignmentDAO) {
        this.accountService = accountService;
        this.catalogService = catalogService;
        this.employeeService = employeeService;
        this.employeeDAO = employeeDAO;
        this.costCenterDAO = costCenterDAO;
        this.costCenterAssignmentDAO = costCenterAssignmentDAO;
    }

    @Override
    @Transactional
    public void run(String... args) {
        if (accountService.findByAccountId("admin") == null) {
            Account provisioned = accountService.provisionAccount("admin");
            String initial = PasswordPolicy.randomInitialPassword();
            accountService.resetPassword(provisioned, initial);
            log.warn("dev 种子：admin 初始密码（仅本次打印，登录后须修改）：{}", initial);
        } else {
            log.info("dev 种子：admin 账号已存在，跳过建档");
        }
        // 幂等绑定：库中已有权限管理员角色时直接分配，不重复建角色与授权
        if (Boolean.TRUE.equals(catalogService.bootstrapAdmin("admin"))) {
            log.info("dev 种子：admin 已绑定权限管理员角色");
        }
        seedEmployees();
        seedEmployeeLogin();
        if (Boolean.TRUE.equals(catalogService.bootstrapOrganizationAdmin("admin"))) {
            log.info("dev 种子：admin 已绑定组织管理员角色");
        }
        if (Boolean.TRUE.equals(catalogService.bootstrapExpenseClaimant(SEED_EMPLOYEE_ID))) {
            log.info("dev 种子：员工 {} 已绑定报销经办角色", SEED_EMPLOYEE_ID);
        }
    }

    // 开发桩员工档案：工号已存在则跳过；收款户名须等于姓名（UC-11-01 V3）。
    // 新建档案会联动开通同工号登录账号（REV-ORG-04）并在同一事务内绑定该员工的流程身份
    // （REV-ORG-07）：初始密码无人知晓，由 seedEmployeeLogin 重置为开发约定值。
    // 存量开发库中已存在的 E1001/E1002 不回溯补开账号（迁移不自动补数据）。
    private void seedEmployees() {
        if (employeeDAO.findByEmployeeId(SEED_EMPLOYEE_ID) == null) {
            employeeService.createEmployee(SEED_EMPLOYEE_ID, "张三", "6222 0202 0000 1234", "张三");
            log.info("dev 种子：已创建员工档案 {}（联动开通同工号账号，密码不可知）", SEED_EMPLOYEE_ID);
        }
        if (employeeDAO.findByEmployeeId("E1002") == null) {
            employeeService.createEmployee("E1002", "李四", "6222 0202 0000 5678", "李四");
            log.info("dev 种子：已创建员工档案 E1002（联动开通同工号账号，密码不可知）");
        }
        seedCostCenterAssignments();
    }

    // 外部成本中心桩：目录项与员工可选关系都从这里播种，模拟上游系统已授权的结果（REV-ORG-05）
    private void seedCostCenterAssignments() {
        if (costCenterDAO.findByCode(SEED_COST_CENTER) == null) {
            costCenterDAO.create(SEED_COST_CENTER, SEED_COST_CENTER_NAME);
            log.info("dev 种子：外部成本中心桩已登记 {}", SEED_COST_CENTER);
        }
        for (String employeeId : new String[] {SEED_EMPLOYEE_ID, "E1002"}) {
            costCenterAssignmentDAO.grant(employeeId, SEED_COST_CENTER);
        }
    }

    // 账号与流程身份分离（REV-AC-03/REV-AC-07）：员工流程身份已随建档自动绑定到同工号账号（REV-ORG-07），
    // admin 保持纯管理账号，不再占用员工流程身份。此处只把仍未首改的开发桩账号密码重置为约定值并打印一次，
    // 供联调以员工身份登录；档案不存在或尚未开通账号时跳过。绑定不改账号状态与授权判定。
    private void seedEmployeeLogin() {
        Account account = accountService.findByAccountId(SEED_EMPLOYEE_ID);
        if (account == null || account.getUser() == null) {
            return;
        }
        if (!Boolean.TRUE.equals(account.isPasswordChangeRequired())) {
            return;
        }
        accountService.resetPassword(account, DEV_EMPLOYEE_PASSWORD);
        log.warn("dev 种子：员工 {} 的登录密码已重置为 {}（待首改，登录后须修改）", SEED_EMPLOYEE_ID,
                DEV_EMPLOYEE_PASSWORD);
    }
}