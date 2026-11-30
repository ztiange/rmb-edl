package rmb.app.common.audit;

// 审计归因的中性契约：助手入口（agent-drive）校验令牌后把会话与令牌标识放进请求属性，
// 审计（app-core）只读这两个字符串。这样 app-core 不必反向依赖 agent-drive，
// 依赖方向保持 agent-drive → app-core。
public final class AuditContext {

    public static final String AGENT_SESSION_ID = "rmb.audit.agentSessionId";
    public static final String AGENT_TOKEN_ID = "rmb.audit.agentTokenId";

    private AuditContext() {
    }
}
