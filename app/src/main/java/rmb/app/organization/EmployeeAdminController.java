package rmb.app.organization;

import java.util.ArrayList;
import java.util.Collection;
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
import rmb.domain.accessctl.AccountService;
import rmb.domain.organization.CostCenter;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeCriteria;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.organization.EmployeeService;
import rmb.domain.organization.ICostCenterCatalog;

// 员工档案管理（步骤 3.5，UC-11-01 建档与维护、UC-11-02 离职）：
// 建档联动开通登录账号（以工号为标识、REV-ORG-04）：账号由领域事件监听器在同一事务内自动开通，
// 本层只补发一次性临时密码并随建档响应交付一次。账号已在同事务内绑定该员工的流程身份
// （REV-ORG-07）；该员工的流程身份已由其他账号代表时跳过绑定，建档照常并在响应中标记未绑定。
// 手工开通账号的流程身份绑定仍归「账号管理」（UC-12-02 流程 E）。
// 离职终止其登录账号：绑定账号与同工号未绑定账号（终态，REV-AC-09、REV-ORG-06），不因在途借款或报销阻塞。
@RestController
@RequestMapping("/api/organization/employees")
public class EmployeeAdminController {

    private static final int MAX_PAGE_SIZE = 100;

    public record EmployeeRequest(String employeeId, String name, String accountNo, String accountName) {
    }

    // 费用归属只读回显（REV-ORG-05）：目录与员工可选范围都由外部系统提供，本系统不维护候选
    public record CostCenterDto(String code, String name) {
    }

    public record EmployeeDto(String employeeId, String name, String accountNo, String accountName,
            List<CostCenterDto> costCenters, String status, String boundAccountId) {
    }

    // 建档结果：临时密码只在此响应出现一次，不落库、不写日志、不可再次获取（REV-ORG-04）；
    // workflowIdentityBound=false 表示该员工已由其他账号代表，本次跳过自动绑定（UC-11-01 V8）
    public record CreatedEmployeeDto(EmployeeDto employee, String temporaryPassword, boolean workflowIdentityBound) {
    }

    @Autowired
    private EmployeeService employeeService;

    @Autowired
    private EmployeeDAO employeeDAO;

    @Autowired
    private AccountService accountService;

    @Autowired
    private ICostCenterCatalog costCenterCatalog;

    @Autowired
    private IObjectFactory objectFactory;

    @GetMapping
    @RequiresPermission(resource = Permissions.ORGANIZATION, action = Permissions.MANAGE_EMPLOYEE)
    @Transactional(readOnly = true)
    public Map<String, Object> list(@RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String employeeId,
            @RequestParam(required = false) String name,
            @RequestParam(required = false) String status) {
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);
        EmployeeCriteria criteria = objectFactory.createQueryCriteria(EmployeeCriteria.class);
        if (employeeId != null && !employeeId.isBlank()) {
            criteria.setEmployeeId(employeeId.trim());
        }
        if (name != null && !name.isBlank()) {
            criteria.setName("%" + name.trim() + "%");
        }
        // 状态来自状态机，criteria 不解析该字段；员工规模小，筛选与分页在此完成
        List<Employee> matched = new ArrayList<>();
        for (Employee employee : criteria.list()) {
            if (matchesStatus(employee, status)) {
                matched.add(employee);
            }
        }
        int total = matched.size();
        int from = Math.min(safePage * safeSize, total);
        int to = Math.min(from + safeSize, total);
        List<EmployeeDto> items = new ArrayList<>();
        for (Employee employee : matched.subList(from, to)) {
            items.add(toDto(employee));
        }
        return Map.of("items", items, "total", total, "page", safePage, "size", safeSize);
    }

    @GetMapping("/{employeeId}")
    @RequiresPermission(resource = Permissions.ORGANIZATION, action = Permissions.MANAGE_EMPLOYEE)
    @Transactional(readOnly = true)
    public EmployeeDto detail(@PathVariable String employeeId) {
        return toDto(requireEmployee(employeeId));
    }

    @PostMapping
    @RequiresPermission(resource = Permissions.ORGANIZATION, action = Permissions.MANAGE_EMPLOYEE)
    @Transactional
    public CreatedEmployeeDto create(@RequestBody EmployeeRequest req) {
        String employeeId = req.employeeId() == null ? "" : req.employeeId().trim();
        if (employeeId.isEmpty()) {
            throw ApiRejection.badRequest("EMPLOYEE_ID_REQUIRED", "请输入工号");
        }
        if (employeeDAO.findByEmployeeId(employeeId) != null) {
            throw ApiRejection.badRequest("EMPLOYEE_ID_TAKEN", "工号已存在");
        }
        // 账号标识等于工号：既有账号占用时拒绝建档，不收养既有账号（UC-11-01 V7）
        if (accountService.findByAccountId(employeeId) != null) {
            throw ApiRejection.badRequest("ACCOUNT_ID_TAKEN", "该工号已被既有登录账号占用");
        }
        Employee employee = employeeService.createEmployee(employeeId, req.name(), req.accountNo(),
                req.accountName());
        // 账号由监听器在 createEmployee 内自动开通，并在同一事务内绑定该员工的流程身份（REV-ORG-07）；
        // 此处补发一次性临时密码交付给建档人，并按账号是否已代表该员工回报绑定结果
        Account account = accountService.findByAccountId(employeeId);
        String temporaryPassword = accountService.issueOneTimeTemporaryPassword(account);
        boolean workflowIdentityBound = account.getUser() != null;
        return new CreatedEmployeeDto(toDto(employee), temporaryPassword, workflowIdentityBound);
    }

    @PostMapping("/{employeeId}/profile")
    @RequiresPermission(resource = Permissions.ORGANIZATION, action = Permissions.MANAGE_EMPLOYEE)
    @Transactional
    public EmployeeDto updateProfile(@PathVariable String employeeId, @RequestBody EmployeeRequest req) {
        // 工号终身占用：维护请求中的 employeeId 一律忽略（UC-11-01 V4）
        Employee employee = employeeService.updateProfile(employeeId, req.name(), req.accountNo(),
                req.accountName());
        return toDto(employee);
    }

    @PostMapping("/{employeeId}/resign")
    @RequiresPermission(resource = Permissions.ORGANIZATION, action = Permissions.MANAGE_EMPLOYEE)
    @Transactional
    public Map<String, Object> resign(@PathVariable String employeeId) {
        requireEmployee(employeeId);
        // 跨模块编排归应用层：先终止已绑定的账号，再登记离职（organization 不反向依赖 accessctl）
        int terminated = terminateBoundAccounts(employeeId);
        employeeService.resign(employeeId);
        return Map.of("ok", true, "terminatedAccounts", terminated);
    }

    // 离职联动（UC-11-02 步骤 2）：绑定本员工的账号一律终止；按工号自动开通、尚未绑定其他员工的
    // 账号同样终止（REV-ORG-06）。同工号账号已绑定其他员工时归属对方，不随本次离职终止；
    // 已终止的幂等跳过（终态，不可启用）
    private int terminateBoundAccounts(String employeeId) {
        AccountCriteria criteria = objectFactory.createQueryCriteria(AccountCriteria.class);
        criteria.setEmployeeId(employeeId);
        int terminated = 0;
        for (Account account : criteria.list()) {
            if (terminateIfActive(account)) {
                terminated++;
            }
        }
        Account autoProvisioned = accountService.findByAccountId(employeeId);
        if (autoProvisioned != null && autoProvisioned.getUser() == null && terminateIfActive(autoProvisioned)) {
            terminated++;
        }
        return terminated;
    }

    private boolean terminateIfActive(Account account) {
        if (Boolean.TRUE.equals(account.isTerminated())) {
            return false;
        }
        accountService.terminate(account);
        return true;
    }

    private Employee requireEmployee(String employeeId) {
        Employee employee = employeeDAO.findByEmployeeId(employeeId);
        if (employee == null) {
            throw ApiRejection.notFound("EMPLOYEE_NOT_FOUND", "员工档案不存在");
        }
        return employee;
    }

    private boolean matchesStatus(Employee employee, String status) {
        if (status == null || status.isBlank()) {
            return true;
        }
        if ("onjob".equals(status)) {
            return Boolean.TRUE.equals(employee.isOnjob());
        }
        if ("resigned".equals(status)) {
            return Boolean.TRUE.equals(employee.isResigned());
        }
        return true;
    }

    private EmployeeDto toDto(Employee employee) {
        // 费用归属来自外部成本中心系统（REV-ORG-05）：本系统只读回显，不落档案、不提供维护入口
        List<CostCenterDto> costCenters = new ArrayList<>();
        Collection<CostCenter> candidates = costCenterCatalog.costCentersOf(employee.getEmployeeId());
        if (candidates != null) {
            for (CostCenter costCenter : candidates) {
                costCenters.add(new CostCenterDto(costCenter.getCode(), costCenter.getName()));
            }
        }
        return new EmployeeDto(employee.getEmployeeId(), employee.getName(), employee.getAccountNo(),
                employee.getAccountName(), costCenters, employee.isResigned() ? "resigned" : "onjob",
                findBoundAccountId(employee.getEmployeeId()));
    }

    // 流程身份绑定由访问控制维护（UC-12-02 流程 E），此处只读回显
    private String findBoundAccountId(String employeeId) {
        AccountCriteria criteria = objectFactory.createQueryCriteria(AccountCriteria.class);
        criteria.setEmployeeId(employeeId);
        List<Account> bound = new ArrayList<>(criteria.list());
        return bound.isEmpty() ? null : bound.get(0).getAccountId();
    }
}
