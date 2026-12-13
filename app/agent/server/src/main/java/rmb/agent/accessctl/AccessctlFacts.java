package rmb.agent.accessctl;

import java.util.List;

/**
 * 助手通道对外披露的授权角色只读事实。
 */
public final class AccessctlFacts {

    public record RoleSummary(String code, String name, String status) {
    }

    public record Grant(String resourceCode, String resourceName, String actionCode, String actionName,
            String status) {
    }

    public record RoleDetail(String code, String name, String status, List<Grant> grants, List<String> members) {
    }

    public record RolePage(String asOf, int page, int size, int total, List<RoleSummary> items) {
    }

    public record RoleDetailResult(String asOf, RoleDetail role) {
    }

    private AccessctlFacts() {
    }
}
