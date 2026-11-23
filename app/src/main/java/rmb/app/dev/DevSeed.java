package rmb.app.dev;

import java.math.BigDecimal;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import rmb.domain.Money;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountService;
import rmb.domain.accessctl.PasswordPolicy;
import rmb.domain.external.BudgetFixtureDAO;
import rmb.domain.external.CostCenterFixtureDAO;
import rmb.domain.external.EmployeeCostCenterAssignmentFixtureDAO;
import rmb.domain.external.QuotaRuleFixtureDAO;
import rmb.domain.external.TaxVerifyFixtureDAO;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.DutyConfigurationService;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.organization.EmployeeService;

// 开发种子：仅非 prod 环境。admin 账号不存在时建档并重置随机初始密码，
// 密码一次性打印到控制台（模拟线下发放），不落任何硬编码凭据。
// 权限点目录与「权限管理员」角色由 SeedAccessControl upgrade 登记，
// 本类只做账号与角色的绑定（data 初始化归 upgrade，见 Q1 裁决）。
// 员工档案与收款账户是 Q4 裁决的开发桩；费用归属来自外部成本中心系统桩（REV-ORG-05）；
// 额度、预算与流程职责是步骤 5 联调所需的开发桩（Q5 口径：单笔 1 万、部门预算 10 万）。
// 需要独立数据的测试可用 app.dev.seed=false 关闭，避免种子职责/额度污染测试前提。
@Component
@Profile("!prod")
@ConditionalOnProperty(name = "app.dev.seed", havingValue = "true", matchIfMissing = true)
public class DevSeed implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(DevSeed.class);

    // 开发桩工号：报销申请需要业务身份与收款账户，prod 环境不播种
    private static final String SEED_EMPLOYEE_ID = "E1001";

    // 开发桩审批人与出纳：备用金审批按「财务审批」职责取人，资金安排由「出纳」承接
    private static final String SEED_APPROVER_ID = "E1002";

    // 开发桩员工登录密码：种子会补做首改，使账号可直接用于联调与走查（UC-11-01、REV-ORG-07）
    private static final String DEV_EMPLOYEE_PASSWORD = "E1001dev1";
    private static final String DEV_APPROVER_PASSWORD = "E1002dev2";

    // 开发桩成本中心：与员工可选关系一样来自外部系统桩，本系统不维护主数据（REV-ORG-05）
    private static final String SEED_COST_CENTER = "CC-RD-PLATFORM";
    private static final String SEED_COST_CENTER_NAME = "研发中心-平台组";

    // Q5 桩口径：单笔上限 1 万、未核销 3 笔且合计 3 万；部门可用预算 10 万
    private static final BigDecimal SEED_SINGLE_LIMIT = new BigDecimal("10000");
    private static final BigDecimal SEED_OUTSTANDING_LIMIT = new BigDecimal("30000");
    private static final int SEED_OUTSTANDING_COUNT = 3;
    private static final BigDecimal SEED_BUDGET = new BigDecimal("100000");

    private static final String CURRENCY = "CNY";

    private final AccountService accountService;

    private final AccessCatalogService catalogService;

    private final EmployeeService employeeService;

    private final EmployeeDAO employeeDAO;

    private final CostCenterFixtureDAO costCenterDAO;

    private final EmployeeCostCenterAssignmentFixtureDAO costCenterAssignmentDAO;

    private final QuotaRuleFixtureDAO quotaDAO;

    private final BudgetFixtureDAO budgetDAO;

    // 税务验真桩的开发票据：本地收票联调使用，未预置的票号一律视为验真失败。
    // 0001 沿用既有演示脚本；0101/0102 供同一申请多次报销的走查（每次收票须用未查重的新票号）。
    private static final String[] DEV_VERIFIED_INVOICE_NOS = {"DEV-INV-0001", "DEV-INV-0101", "DEV-INV-0102"};

    private final DutyConfigurationService dutyService;

    private final TaxVerifyFixtureDAO taxVerifyDAO;

    public DevSeed(AccountService accountService, AccessCatalogService catalogService,
            EmployeeService employeeService, EmployeeDAO employeeDAO, CostCenterFixtureDAO costCenterDAO,
            EmployeeCostCenterAssignmentFixtureDAO costCenterAssignmentDAO, QuotaRuleFixtureDAO quotaDAO,
            BudgetFixtureDAO budgetDAO, DutyConfigurationService dutyService, TaxVerifyFixtureDAO taxVerifyDAO) {
        this.accountService = accountService;
        this.catalogService = catalogService;
        this.employeeService = employeeService;
        this.employeeDAO = employeeDAO;
        this.costCenterDAO = costCenterDAO;
        this.costCenterAssignmentDAO = costCenterAssignmentDAO;
        this.quotaDAO = quotaDAO;
        this.budgetDAO = budgetDAO;
        this.dutyService = dutyService;
        this.taxVerifyDAO = taxVerifyDAO;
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
        seedEmployeeLogin(SEED_EMPLOYEE_ID, DEV_EMPLOYEE_PASSWORD);
        seedEmployeeLogin(SEED_APPROVER_ID, DEV_APPROVER_PASSWORD);
        if (Boolean.TRUE.equals(catalogService.bootstrapOrganizationAdmin("admin"))) {
            log.info("dev 种子：admin 已绑定组织管理员角色");
        }
        if (Boolean.TRUE.equals(catalogService.bootstrapExpenseClaimant(SEED_EMPLOYEE_ID))) {
            log.info("dev 种子：员工 {} 已绑定报销经办角色", SEED_EMPLOYEE_ID);
        }
        // 职责指定与业务权限分离（REV-ORG-08）：审批人/出纳角色授予办理权限，职责指定回答「谁来做」
        if (Boolean.TRUE.equals(catalogService.bootstrapExpenseApprover(SEED_APPROVER_ID))) {
            log.info("dev 种子：员工 {} 已绑定费用审批人角色", SEED_APPROVER_ID);
        }
        if (Boolean.TRUE.equals(catalogService.bootstrapCashier(SEED_APPROVER_ID))) {
            log.info("dev 种子：员工 {} 已绑定出纳角色", SEED_APPROVER_ID);
        }
        if (Boolean.TRUE.equals(catalogService.bootstrapDutyAdmin("admin"))) {
            log.info("dev 种子：admin 已绑定流程职责管理员角色");
        }
        seedDuties();
        seedFundFixtures();
        seedTaxVerifyFixture();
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
    // admin 保持纯管理账号，不再占用员工流程身份。此处只处理仍未首改的开发桩账号：重置为约定密码并补做首改，
    // 转为正常状态；权限判定要求账号正常（isAllowed），否则免密走查会被判无权限。
    // 档案不存在或尚未开通账号时跳过；已正常的账号不动，重启不重置联调状态。
    private void seedEmployeeLogin(String employeeId, String password) {
        Account account = accountService.findByAccountId(employeeId);
        if (account == null || account.getUser() == null) {
            return;
        }
        if (!Boolean.TRUE.equals(account.isPasswordChangeRequired())) {
            return;
        }
        accountService.resetPassword(account, password);
        account.changePassword(PasswordPolicy.hash(password));
        log.warn("dev 种子：员工 {} 的登录密码已重置为 {}，并补做首改转为正常（走查免密登录直接可用）",
                employeeId, password);
    }

    // 流程职责指定（UC-11-05）：财务审批与出纳各自指定到开发桩审批人；重复执行幂等（V1–V3）。
    private void seedDuties() {
        dutyService.assign(DutyCode.financeApproval, SEED_APPROVER_ID);
        dutyService.assign(DutyCode.cashier, SEED_APPROVER_ID);
        log.info("dev 种子：财务审批与出纳职责已指定到员工 {}", SEED_APPROVER_ID);
    }

    // 额度与部门预算桩（Q5 口径）：额度规则归费控外部系统，预算余额归预算系统（REV-ORG-05）。
    // 已存在即跳过，不在重启时重置联调中被消耗/占用的余额。
    private void seedFundFixtures() {
        for (String employeeId : new String[] {SEED_EMPLOYEE_ID, SEED_APPROVER_ID}) {
            if (quotaDAO.ruleFor(employeeId, CURRENCY) == null) {
                quotaDAO.create(employeeId, CURRENCY, money(SEED_SINGLE_LIMIT), SEED_OUTSTANDING_COUNT,
                        money(SEED_OUTSTANDING_LIMIT));
                log.info("dev 种子：员工 {} 的额度规则已登记（单笔 {}、未核销最多 {} 笔）", employeeId,
                        SEED_SINGLE_LIMIT, SEED_OUTSTANDING_COUNT);
            }
        }
        if (budgetDAO.budgetFor(SEED_COST_CENTER, CURRENCY) == null) {
            budgetDAO.create(SEED_COST_CENTER, CURRENCY, money(SEED_BUDGET));
            log.info("dev 种子：成本中心 {} 的可用预算已登记 {}", SEED_COST_CENTER, SEED_BUDGET);
        }
    }

    // 税务验真桩（测试/联调用）：预置少量可通过验真的票号，其余票号仍按未通过处理。
    private void seedTaxVerifyFixture() {
        for (String invoiceNo : DEV_VERIFIED_INVOICE_NOS) {
            if (taxVerifyDAO.findByInvoiceNo(invoiceNo) == null) {
                taxVerifyDAO.create(invoiceNo, true);
                log.info("dev 种子：票号 {} 的税务验真桩已预置为通过", invoiceNo);
            }
        }
    }

    private Money money(BigDecimal amount) {
        Money money = new Money();
        money.setAmount(amount);
        money.setCurrency(CURRENCY);
        return money;
    }
}