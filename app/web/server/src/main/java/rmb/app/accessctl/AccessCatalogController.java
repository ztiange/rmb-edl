package rmb.app.accessctl;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Action;
import rmb.domain.accessctl.Resource;

// 权限点目录查询（步骤 1）：资源与动作由 SeedAccessControl upgrade 登记，
// 本端点只读，供配置界面与权限点一致性检查使用（UC-12-01 §1、§7）。
@RestController
@RequestMapping("/api/accessctl")
public class AccessCatalogController {

    public record ActionDto(String code, String name) {
    }

    public record ResourceDto(String code, String name, List<ActionDto> actions) {
    }

    @Autowired
    private AccessCatalogService catalogService;

    @GetMapping("/catalog")
    @RequiresPermission(resource = Permissions.ACCESSCTL, action = Permissions.CONFIGURE)
    @Transactional
    public Map<String, Object> catalog() {
        List<ResourceDto> resources = new ArrayList<>();
        for (Resource resource : catalogService.getResources()) {
            List<ActionDto> actions = new ArrayList<>();
            for (Action action : resource.getActions()) {
                actions.add(new ActionDto(action.getCode(), action.getName()));
            }
            resources.add(new ResourceDto(resource.getCode(), resource.getName(), actions));
        }
        return Map.of("resources", resources);
    }
}
