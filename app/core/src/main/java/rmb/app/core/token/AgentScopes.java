package rmb.app.core.token;

import java.util.Set;

// 助手令牌的能力档位（D6/D7 的落点）。
//
// read    读事实：只读模型与派生。
// management.read 管理读取：读取组织与访问控制的管理事实，必须与 read 同时签发。
// propose 提议：可以准备写请求（建草稿、改稿），仍不能替员工落锤。
// confirm 落锤：提交、批准、声明、匹配。正式环境不签发本档——确认必须由员工在页面完成；
//         开发测试可用 rmb.agent.dev-direct-confirm=true 打开，且只在助手通道内生效。
public final class AgentScopes {

    public static final String READ = "read";

    public static final String MANAGEMENT_READ = "management.read";

    public static final String PROPOSE = "propose";

    public static final String CONFIRM = "confirm";

    public static final Set<String> ALL = Set.of(READ, MANAGEMENT_READ, PROPOSE, CONFIRM);

    private AgentScopes() {
    }
}
