package rmb.app.accessctl;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.common.ApiRejection;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountCriteria;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.accessctl.integration.AccountabilityFromEmployee;
import rmb.domain.accessctl.integration.EmployeeAccounts;
import rmb.domain.accessctl.PasswordPolicy;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeDAO;

// 账号管理（步骤 2，UC-12-02 流程 B/C/D/E 与 V3、V4、V7、V10）：
// 列表、开通、重置临时密码、停用 / 启用、绑定流程身份。临时密码由管理员输入（P2 强度校验），
// 开通的初始密码仍由领域随机生成且不交付（P3/P4）。写操作在本事务内重新加载账号。
// 「终止」是员工离职联动产生的终态（REV-AC-09），不设管理入口，对终止账号的管理动作一律拒绝。
@RestController
@RequestMapping("/api/accessctl/accounts")
public class AccountAdminController {

    private static final int MAX_PAGE_SIZE = 100;

    public record ProvisionRequest(String accountId) {
    }

    public record ResetPasswordRequest(String temporaryPassword) {
    }

    public record BindEmployeeRequest(String employeeId) {
    }

    public record AccountDto(String accountId, String status, String employeeId) {
    }

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private EmployeeAccounts employeeAccounts;

    @Autowired
    private EmployeeDAO employeeDAO;

    @Autowired
    private IObjectFactory objectFactory;

    @GetMapping
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.MANAGE_ACCOUNT)
    @Transactional(readOnly = true)
    public Map<String, Object> list(@RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String accountId) {
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);
        AccountCriteria criteria = objectFactory.createQueryCriteria(AccountCriteria.class);
        if (accountId != null && !accountId.isBlank()) {
            criteria.setAccountId(accountId.trim());
        }
        criteria.addASC("accountId");
        criteria.setStart(safePage * safeSize);
        criteria.setLimit(safeSize);
        List<AccountDto> items = new ArrayList<>();
        for (Account account : criteria.list()) {
            items.add(toDto(account));
        }
        return Map.of("items", items, "total", criteria.count(), "page", safePage, "size", safeSize);
    }

    @PostMapping
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.MANAGE_ACCOUNT)
    @Transactional
    public Map<String, Object> provision(@RequestBody ProvisionRequest req) {
        String accountId = req.accountId() == null ? "" : req.accountId().trim();
        if (accountId.isEmpty()) {
            throw ApiRejection.badRequest("ACCOUNT_ID_REQUIRED", "请输入账号标识");
        }
        if (accountDAO.findByAccountId(accountId) != null) {
            throw ApiRejection.badRequest("ACCOUNT_ID_TAKEN", "账号标识已被占用");
        }
        Account account = accountDAO.create(accountId);
        return Map.of("accountId", account.getAccountId(), "status", account.getStatus().name());
    }

    // 流程 E：绑定员工流程身份（手工开通与存量账号；建档自动开通的账号已随建档绑定，REV-ORG-07）。
    // 只影响流程参与能力，不改账号状态与授权判定（REV-AC-11）
    @PostMapping("/{accountId}/bind-employee")
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.BIND_IDENTITY)
    @Transactional
    public Map<String, Object> bindEmployee(@PathVariable String accountId,
            @RequestBody BindEmployeeRequest req) {
        Account account = requireAccount(accountId);
        if (Boolean.TRUE.equals(account.isTerminated())) {
            throw ApiRejection.badRequest("ACCOUNT_TERMINATED", "账号已终止，不能绑定流程身份");
        }
        String employeeId = req.employeeId() == null ? "" : req.employeeId().trim();
        if (employeeId.isEmpty()) {
            throw ApiRejection.badRequest("EMPLOYEE_ID_REQUIRED", "请输入工号");
        }
        Employee employee = employeeDAO.findByEmployeeId(employeeId);
        if (employee == null) {
            throw ApiRejection.notFound("EMPLOYEE_NOT_FOUND", "员工档案不存在");
        }
        if (Boolean.TRUE.equals(employee.isResigned())) {
            throw ApiRejection.badRequest("EMPLOYEE_RESIGNED", "离职员工的流程身份不可再绑定");
        }
        account.bindAccountability(AccountabilityFromEmployee.toRef(employee));
        return Map.of("ok", true, "employeeId", employeeId);
    }

    @PostMapping("/{accountId}/reset-password")
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.MANAGE_ACCOUNT)
    @Transactional
    public Map<String, Object> resetPassword(@PathVariable String accountId,
            @RequestBody ResetPasswordRequest req) {
        Account account = requireAccount(accountId);
        // 用例 B 步骤 1：停用账号须先启用；终止账号无恢复路径（V10）
        if (Boolean.TRUE.equals(account.isTerminated())) {
            throw ApiRejection.badRequest("ACCOUNT_TERMINATED", "账号已终止，不能重置密码");
        }
        if (Boolean.TRUE.equals(account.isInactive())) {
            throw ApiRejection.badRequest("ACCOUNT_INACTIVE", "账号已停用，请先启用");
        }
        String temporaryPassword = req.temporaryPassword();
        if (temporaryPassword == null || !PasswordPolicy.isStrong(temporaryPassword)) {
            throw ApiRejection.badRequest("WEAK_PASSWORD", "8-64 位，须同时包含字母和数字");
        }
        account.resetToTemporaryPassword(temporaryPassword);
        return Map.of("ok", true, "status", account.getStatus().name());
    }

    @PostMapping("/{accountId}/disable")
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.MANAGE_ACCOUNT)
    @Transactional
    public Map<String, Object> disable(@PathVariable String accountId) {
        Account account = requireAccount(accountId);
        if (Boolean.TRUE.equals(account.isTerminated())) {
            throw ApiRejection.badRequest("ACCOUNT_TERMINATED", "账号已终止，不能停用");
        }
        if (!Boolean.TRUE.equals(account.isInactive())) {
            account.disableAccount();
        }
        return Map.of("ok", true, "status", account.getStatus().name());
    }

    @PostMapping("/{accountId}/enable")
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.MANAGE_ACCOUNT)
    @Transactional
    public Map<String, Object> enable(@PathVariable String accountId) {
        Account account = requireAccount(accountId);
        if (Boolean.TRUE.equals(account.isTerminated())) {
            throw ApiRejection.badRequest("ACCOUNT_TERMINATED", "账号已终止，不能启用");
        }
        if (Boolean.TRUE.equals(account.isInactive())) {
            account.enableAccount();
        }
        return Map.of("ok", true, "status", account.getStatus().name());
    }

    private Account requireAccount(String accountId) {
        Account account = accountDAO.findByAccountId(accountId);
        if (account == null) {
            throw ApiRejection.notFound("ACCOUNT_NOT_FOUND", "账号不存在");
        }
        return account;
    }

    private AccountDto toDto(Account account) {
        Employee employee = employeeAccounts.employeeOf(account);
        String employeeId = employee == null ? null : employee.getEmployeeId();
        return new AccountDto(account.getAccountId(), account.getStatus().name(), employeeId);
    }
}
