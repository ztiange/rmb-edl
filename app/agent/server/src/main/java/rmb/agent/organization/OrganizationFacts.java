package rmb.agent.organization;

import java.util.List;

/**
 * 助手通道对外披露的组织只读事实。
 *
 * 这些 DTO 是出站白名单，完整页面 DTO 中的收款资料和账号绑定标识不在这里出现。
 */
public final class OrganizationFacts {

    public record EmployeeSummary(String employeeId, String name, String status, boolean accountBound) {
    }

    public record CostCenter(String code, String name) {
    }

    public record EmployeeDetail(String employeeId, String name, String status, boolean accountBound,
            List<CostCenter> costCenters) {
    }

    public record EmployeePage(String asOf, int page, int size, int total, List<EmployeeSummary> items) {
    }

    public record EmployeeDetailResult(String asOf, EmployeeDetail employee) {
    }

    public record Duty(String code, String label, String assigneeEmployeeId, String assigneeName,
            String assignedAt) {
    }

    public record DutyList(String asOf, int total, List<Duty> items) {
    }

    private OrganizationFacts() {
    }
}
