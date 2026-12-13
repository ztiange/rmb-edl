package rmb.app.core.accessctl;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import edu.fudan.mylang.pf.IObjectFactory;
import edu.fudan.mylang.pf.IParameterizedQuery;
import rmb.app.common.ApiRejection;
import rmb.domain.accessctl.Action;
import rmb.domain.accessctl.Grant;
import rmb.domain.accessctl.Role;
import rmb.domain.accessctl.RoleAssignment;
import rmb.domain.accessctl.RoleCriteria;
import rmb.domain.accessctl.RoleDAO;

/**
 * 授权角色、授权项与成员关系的共享只读查询。
 */
@Component
public class RoleQuery {

    private static final int MAX_PAGE_SIZE = 100;

    public record RoleFact(String code, String name, String status) {
    }

    public record GrantFact(String resourceCode, String resourceName, String actionCode, String actionName,
            String status) {
    }

    public record RoleDetail(String code, String name, String status, List<GrantFact> grants,
            List<String> members) {
    }

    public record Page(List<RoleFact> items, int total, int page, int size) {
    }

    @Autowired
    private RoleDAO roleDAO;

    @Autowired
    private IObjectFactory objectFactory;

    @Transactional(readOnly = true)
    public Page list(String info, int requestedPage, int requestedSize) {
        int page = Math.max(requestedPage, 0);
        int size = Math.min(Math.max(requestedSize, 1), MAX_PAGE_SIZE);
        RoleCriteria criteria = objectFactory.createQueryCriteria(RoleCriteria.class);
        if (info != null && !info.isBlank()) {
            criteria.setInfo("%" + info.trim() + "%");
        }
        criteria.addASC("code");
        int total = criteria.count();
        long offset = (long) page * size;
        if (offset >= total) {
            return new Page(List.of(), total, page, size);
        }
        criteria.setStart((int) offset);
        criteria.setLimit(size);

        List<Role> roles = new ArrayList<>();
        for (Role role : criteria.list()) {
            roles.add(role);
        }
        roles.sort(Comparator.comparing(Role::getCode));
        List<RoleFact> items = new ArrayList<>();
        for (Role role : roles) {
            items.add(new RoleFact(role.getCode(), role.getName(), statusOf(role)));
        }
        return new Page(List.copyOf(items), total, page, size);
    }

    @Transactional(readOnly = true)
    public RoleDetail detail(String code) {
        String normalizedCode = code == null ? "" : code.trim();
        if (normalizedCode.isEmpty()) {
            throw ApiRejection.badRequest("ROLE_CODE_REQUIRED", "请输入角色码");
        }
        Role role = roleDAO.findByCode(normalizedCode);
        if (role == null) {
            throw ApiRejection.notFound("ROLE_NOT_FOUND", "角色不存在");
        }

        List<GrantFact> grants = new ArrayList<>();
        for (Grant grant : role.capabilities()) {
            Action action = grant.getAction();
            grants.add(new GrantFact(action.getResource().getCode(), action.getResource().getName(),
                    action.getCode(), action.getName(),
                    Boolean.TRUE.equals(grant.isDisabled()) ? "disabled" : "active"));
        }
        grants.sort(Comparator.comparing(GrantFact::resourceCode).thenComparing(GrantFact::actionCode));
        return new RoleDetail(role.getCode(), role.getName(), statusOf(role), List.copyOf(grants),
                memberIds(role));
    }

    private List<String> memberIds(Role role) {
        IParameterizedQuery<RoleAssignment> query = objectFactory.createGenericQuery(RoleAssignment.class,
                "select ra from rmb.domain.accessctl.RoleAssignment as ra where ra.role = (:role) "
                        + "order by ra.account.accountId asc");
        query.setParameter("role", role);
        List<String> ids = new ArrayList<>();
        for (RoleAssignment assignment : query.list()) {
            ids.add(assignment.getAccount().getAccountId());
        }
        return List.copyOf(ids);
    }

    public static String statusOf(Role role) {
        return Boolean.TRUE.equals(role.isDisabled()) ? "disabled" : "active";
    }
}
