package rmb.app.common.audit;

/**
 * 一次 REST 调用的审计记录：一条调用一条记录。
 *
 * 关注点只有接入层能回答的四件事：谁、何时、调了什么、结果是什么。
 * 业务事实（谁审批、谁声明）仍留在领域模型里，不在这里重复。
 */
public record RestAuditRecord(
        String requestId,
        String startedAt,
        String finishedAt,
        long durationMs,
        String method,
        String path,
        String query,
        int status,
        String accountId,
        String channel,
        String agentSessionId,
        String agentTokenId,
        String payload,
        String result) {
}
