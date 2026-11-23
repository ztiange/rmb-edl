package rmb.app.accessctl;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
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
import rmb.domain.accessctl.Action;
import rmb.domain.accessctl.ActionDAO;
import rmb.domain.accessctl.Grant;
import rmb.domain.accessctl.ResourceDAO;
import rmb.domain.accessctl.Role;
import rmb.domain.accessctl.RoleCriteria;
import rmb.domain.accessctl.RoleDAO;

// 角色与授权配置（步骤 3，UC-12-01）：建角色、停用 / 启用角色、
// 授予 / 停用 / 撤销授权、分配 / 移除角色。资源与动作目录按 REV-AC-08
// 由代码声明并经首启初始化登记，本控制器只读目录、不写目录。
// 所有端点需 accessctl:configure；配置即时生效，判定在 AuthInterceptor 每请求查库。
@RestController
@RequestMapping("/api/accessctl/roles")
public class RoleAdminController {

    private static final int MAX_PAGE_SIZE = 100;

    public record RoleRequest(String code, String name) {
    }

    public record GrantRequest(String resourceCode, String actionCode) {
    }

    public record MemberRequest(String accountId) {
    }

    public record RoleDto(String code, String name, String status) {
    }

    public record GrantDto(String resourceCode, String resourceName,
            String actionCode, String actionName, String status) {
    }

    public record RoleDetailDto(String code, String name, String status,
            List<GrantDto> grants, List<String> members) {
    }

    @Autowired
    private RoleDAO roleDAO;

    @Autowired
    private ResourceDAO resourceDAO;

    @Autowired
    private ActionDAO actionDAO;

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private IObjectFactory objectFactory;

    @GetMapping
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.CONFIGURE)
    @Transactional(readOnly = true)
    public Map<String, Object> list(@RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String info) {
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);
        RoleCriteria criteria = objectFactory.createQueryCriteria(RoleCriteria.class);
        if (info != null && !info.isBlank()) {
            criteria.setInfo("%" + info.trim() + "%");
        }
        criteria.addASC("code");
        criteria.setStart(safePage * safeSize);
        criteria.setLimit(safeSize);
        List<RoleDto> items = new ArrayList<>();
        for (Role role : criteria.list()) {
            items.add(new RoleDto(role.getCode(), role.getName(), statusOf(role)));
        }
        return Map.of("items", items, "total", criteria.count(), "page", safePage, "size", safeSize);
    }

    @PostMapping
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.CONFIGURE)
    @Transactional
    public Map<String, Object> create(@RequestBody RoleRequest req) {
        String code = req.code() == null ? "" : req.code().trim();
        String name = req.name() == null ? "" : req.name().trim();
        if (code.isEmpty()) {
            throw ApiRejection.badRequest("ROLE_CODE_REQUIRED", "请输入角色码");
        }
        if (name.isEmpty()) {
            throw ApiRejection.badRequest("ROLE_NAME_REQUIRED", "请输入角色名称");
        }
        if (roleDAO.findByCode(code) != null) {
            throw ApiRejection.badRequest("ROLE_CODE_TAKEN", "角色码已被占用");
        }
        Role role = roleDAO.create(code, name);
        return Map.of("code", role.getCode(), "status", statusOf(role));
    }

    @GetMapping("/{code}")
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.CONFIGURE)
    @Transactional(readOnly = true)
    public RoleDetailDto detail(@PathVariable String code) {
        Role role = requireRole(code);
        List<GrantDto> grants = new ArrayList<>();
        for (Grant grant : capabilities(role)) {
            Action action = grant.getAction();
            grants.add(new GrantDto(
                    action.getResource().getCode(), action.getResource().getName(),
                    action.getCode(), action.getName(),
                    Boolean.TRUE.equals(grant.isDisabled()) ? "disabled" : "active"));
        }
        grants.sort(Comparator.comparing(GrantDto::resourceCode).thenComparing(GrantDto::actionCode));
        return new RoleDetailDto(role.getCode(), role.getName(), statusOf(role), grants, memberIds(role));
    }

    @PostMapping("/{code}/disable")
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.CONFIGURE)
    @Transactional
    public Map<String, Object> disable(@PathVariable String code) {
        Role role = requireRole(code);
        if (!Boolean.TRUE.equals(role.isDisabled())) {
            role.disable();
        }
        return Map.of("ok", true, "status", statusOf(role));
    }

    @PostMapping("/{code}/enable")
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.CONFIGURE)
    @Transactional
    public Map<String, Object> enable(@PathVariable String code) {
        Role role = requireRole(code);
        if (Boolean.TRUE.equals(role.isDisabled())) {
            role.enable();
        }
        return Map.of("ok", true, "status", statusOf(role));
    }

    @PostMapping("/{code}/grants")
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.CONFIGURE)
    @Transactional
    public Map<String, Object> grant(@PathVariable String code, @RequestBody GrantRequest req) {
        Role role = requireRole(code);
        Action action = requireAction(req.resourceCode(), req.actionCode());
        role.grant(action);
        return Map.of("ok", true);
    }

    @PostMapping("/{code}/grants/{resourceCode}/{actionCode}/disable")
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.CONFIGURE)
    @Transactional
    public Map<String, Object> disableGrant(@PathVariable String code,
            @PathVariable String resourceCode, @PathVariable String actionCode) {
        Role role = requireRole(code);
        Action action = requireAction(resourceCode, actionCode);
        requireGrant(role, action);
        role.disableGrant(action);
        return Map.of("ok", true);
    }

    @DeleteMapping("/{code}/grants/{resourceCode}/{actionCode}")
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.CONFIGURE)
    @Transactional
    public Map<String, Object> revokeGrant(@PathVariable String code,
            @PathVariable String resourceCode, @PathVariable String actionCode) {
        Role role = requireRole(code);
        Action action = requireAction(resourceCode, actionCode);
        requireGrant(role, action);
        role.revokeGrant(action);
        return Map.of("ok", true);
    }

    @PostMapping("/{code}/members")
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.CONFIGURE)
    @Transactional
    public Map<String, Object> assignMember(@PathVariable String code, @RequestBody MemberRequest req) {
        Role role = requireRole(code);
        Account account = requireAccount(req.accountId());
        account.assignRole(role);
        return Map.of("ok", true);
    }

    @DeleteMapping("/{code}/members/{accountId}")
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.CONFIGURE)
    @Transactional
    public Map<String, Object> revokeMember(@PathVariable String code, @PathVariable String accountId) {
        Role role = requireRole(code);
        Account account = requireAccount(accountId);
        account.revokeRole(role);
        return Map.of("ok", true);
    }

    private Role requireRole(String code) {
        Role role = roleDAO.findByCode(code);
        if (role == null) {
            throw ApiRejection.notFound("ROLE_NOT_FOUND", "角色不存在");
        }
        return role;
    }

    private Action requireAction(String resourceCode, String actionCode) {
        Action action = actionDAO.findAction(resourceCode, actionCode);
        if (action == null) {
            throw ApiRejection.notFound("ACTION_NOT_FOUND", "权限点不存在");
        }
        return action;
    }

    // 授权读写都以按角色码的查询为准，不依赖 role.grants 反向集合的实例内新鲜度：
    // grantPermission / revokePermission 直接建删 Grant 记录，同一事务内反向集合可能是旧快照。
    private List<Grant> capabilities(Role role) {
        List<Grant> grants = new ArrayList<>();
        for (Grant grant : role.capabilities()) {
            grants.add(grant);
        }
        return grants;
    }

    private Grant requireGrant(Role role, Action action) {
        for (Grant grant : capabilities(role)) {
            if (grant.getAction().getCode().equals(action.getCode())
                    && grant.getAction().getResource().getCode().equals(action.getResource().getCode())) {
                return grant;
            }
        }
        throw ApiRejection.badRequest("GRANT_NOT_FOUND", "该角色没有此授权");
    }

    private Account requireAccount(String accountId) {
        if (accountId == null || accountId.isBlank()) {
            throw ApiRejection.badRequest("ACCOUNT_ID_REQUIRED", "请输入账号标识");
        }
        Account account = accountDAO.findByAccountId(accountId.trim());
        if (account == null) {
            throw ApiRejection.notFound("ACCOUNT_NOT_FOUND", "账号不存在");
        }
        return account;
    }

    // 角色成员：账号只提供「账号 → 角色」方向，反向遍历账号过滤。
    // 账号规模有限时可接受；若成员查询成为热点，再按 §2.3 提 RoleAssignmentCriteria 的 domain 变更。
    private List<String> memberIds(Role role) {
        AccountCriteria criteria = objectFactory.createQueryCriteria(AccountCriteria.class);
        criteria.addASC("accountId");
        List<String> ids = new ArrayList<>();
        for (Account account : criteria.list()) {
            for (Role assigned : account.roles()) {
                if (role.getCode().equals(assigned.getCode())) {
                    ids.add(account.getAccountId());
                    break;
                }
            }
        }
        return ids;
    }

    private String statusOf(Role role) {
        return Boolean.TRUE.equals(role.isDisabled()) ? "disabled" : "active";
    }
}
