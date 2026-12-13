package rmb.app.core.organization;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.function.Function;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.common.ApiRejection;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.integration.EmployeeAccounts;
import rmb.domain.organization.CostCenter;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeCriteria;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.organization.ICostCenterCatalog;

/**
 * 员工档案的共享只读查询。
 *
 * 页面通道与助手通道共用筛选、排序、分页和详情语义；各通道只决定哪些事实可以出站。
 */
@Component
public class EmployeeQuery {

    private static final int MAX_PAGE_SIZE = 100;

    public record Filter(String employeeId, String name, String status) {
    }

    public record CostCenterFact(String code, String name) {
    }

    public record EmployeeFact(String employeeId, String name, String accountNo, String accountName,
            List<CostCenterFact> costCenters, String status, String boundAccountId) {
    }

    public record Summary(String employeeId, String name, String status, boolean accountBound) {
    }

    public record Page<T>(List<T> items, int total, int page, int size) {
    }

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private EmployeeDAO employeeDAO;

    @Autowired
    private EmployeeAccounts employeeAccounts;

    @Autowired
    private ICostCenterCatalog costCenterCatalog;

    @Transactional(readOnly = true)
    public Page<EmployeeFact> list(Filter filter, int page, int size) {
        return list(filter, page, size, this::toFact);
    }

    // 名单无需逐人调用费用归属目录，也不组装收款资料和绑定账号标识。
    @Transactional(readOnly = true)
    public Page<Summary> summaries(Filter filter, int page, int size) {
        return list(filter, page, size, employee -> new Summary(employee.getEmployeeId(),
                employee.getName(), statusOf(employee), employeeAccounts.accountOf(employee) != null));
    }

    private <T> Page<T> list(Filter filter, int requestedPage, int requestedSize, Function<Employee, T> project) {
        String status = normalizeStatus(filter == null ? null : filter.status());
        int page = Math.max(requestedPage, 0);
        int size = Math.min(Math.max(requestedSize, 1), MAX_PAGE_SIZE);

        EmployeeCriteria criteria = objectFactory.createQueryCriteria(EmployeeCriteria.class);
        if (filter != null && filter.employeeId() != null && !filter.employeeId().isBlank()) {
            criteria.setEmployeeId(filter.employeeId().trim());
        }
        if (filter != null && filter.name() != null && !filter.name().isBlank()) {
            criteria.setName("%" + filter.name().trim() + "%");
        }

        List<Employee> matched = new ArrayList<>();
        for (Employee employee : criteria.list()) {
            if (matchesStatus(employee, status)) {
                matched.add(employee);
            }
        }
        matched.sort(Comparator.comparing(Employee::getEmployeeId));

        int total = matched.size();
        int from = (int) Math.min((long) page * size, total);
        int to = from + Math.min(size, total - from);
        return new Page<>(matched.subList(from, to).stream().map(project).toList(), total, page, size);
    }

    @Transactional(readOnly = true)
    public EmployeeFact detail(String employeeId) {
        String normalizedId = employeeId == null ? "" : employeeId.trim();
        if (normalizedId.isEmpty()) {
            throw ApiRejection.badRequest("EMPLOYEE_ID_REQUIRED", "请输入工号");
        }
        Employee employee = employeeDAO.findByEmployeeId(normalizedId);
        if (employee == null) {
            throw ApiRejection.notFound("EMPLOYEE_NOT_FOUND", "员工档案不存在");
        }
        return toFact(employee);
    }

    private EmployeeFact toFact(Employee employee) {
        List<CostCenterFact> costCenters = new ArrayList<>();
        Collection<CostCenter> candidates = costCenterCatalog.costCentersOf(employee.getEmployeeId());
        if (candidates != null) {
            for (CostCenter costCenter : candidates) {
                costCenters.add(new CostCenterFact(costCenter.getCode(), costCenter.getName()));
            }
        }
        costCenters.sort(Comparator.comparing(CostCenterFact::code));
        return new EmployeeFact(employee.getEmployeeId(), employee.getName(), employee.getAccountNo(),
                employee.getAccountName(), List.copyOf(costCenters),
                statusOf(employee), boundAccountId(employee));
    }

    private String statusOf(Employee employee) {
        return Boolean.TRUE.equals(employee.isResigned()) ? "resigned" : "onjob";
    }

    private String boundAccountId(Employee employee) {
        Account account = employeeAccounts.accountOf(employee);
        return account == null ? null : account.getAccountId();
    }

    private String normalizeStatus(String status) {
        if (status == null || status.isBlank()) {
            return null;
        }
        String normalized = status.trim();
        if (!"onjob".equals(normalized) && !"resigned".equals(normalized)) {
            throw ApiRejection.badRequest("EMPLOYEE_STATUS_INVALID", "员工状态只支持 onjob 或 resigned");
        }
        return normalized;
    }

    private boolean matchesStatus(Employee employee, String status) {
        if (status == null) {
            return true;
        }
        if ("onjob".equals(status)) {
            return Boolean.TRUE.equals(employee.isOnjob());
        }
        return Boolean.TRUE.equals(employee.isResigned());
    }
}
