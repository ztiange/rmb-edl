package rmb.agent.accessctl;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.core.accessctl.RoleQuery;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;

/**
 * 助手通道的授权角色只读 API。
 */
@RestController
@RequestMapping("/api/agent/accessctl/roles")
public class AccessctlReadController {

    @Autowired
    private RoleQuery roleQuery;

    @GetMapping
    @RequiresAgentScope(AgentScopes.MANAGEMENT_READ)
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.CONFIGURE)
    @Transactional(readOnly = true)
    public AccessctlFacts.RolePage roles(@RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String info) {
        RoleQuery.Page result = roleQuery.list(info, page, size);
        List<AccessctlFacts.RoleSummary> items = new ArrayList<>();
        for (RoleQuery.RoleFact role : result.items()) {
            items.add(new AccessctlFacts.RoleSummary(role.code(), role.name(), role.status()));
        }
        return new AccessctlFacts.RolePage(Instant.now().toString(), result.page(), result.size(),
                result.total(), List.copyOf(items));
    }

    @GetMapping("/{code}")
    @RequiresAgentScope(AgentScopes.MANAGEMENT_READ)
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.CONFIGURE)
    @Transactional(readOnly = true)
    public AccessctlFacts.RoleDetailResult role(@PathVariable String code) {
        RoleQuery.RoleDetail source = roleQuery.detail(code);
        List<AccessctlFacts.Grant> grants = new ArrayList<>();
        for (RoleQuery.GrantFact grant : source.grants()) {
            grants.add(new AccessctlFacts.Grant(grant.resourceCode(), grant.resourceName(),
                    grant.actionCode(), grant.actionName(), grant.status()));
        }
        AccessctlFacts.RoleDetail role = new AccessctlFacts.RoleDetail(source.code(), source.name(),
                source.status(), List.copyOf(grants), source.members());
        return new AccessctlFacts.RoleDetailResult(Instant.now().toString(), role);
    }
}
