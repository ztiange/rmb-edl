package rmb.agent.channel;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import jakarta.servlet.http.HttpServletRequest;
import rmb.app.common.ApiRejection;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.AgentTokenService;

/**
 * 会话内确认（A 档，测试场景）：把「要提交什么」先交给员工看，再允许落锤。
 *
 * 正式环境的确认边界仍然是页面通道（{@link WriteGuard#requireConfirmation(HttpServletRequest)}）。
 * 打开本能力后，受约束的落锤端点第一次调用不执行，而是返回服务端生成的待确认摘要
 * （{@link Confirmation}）；助手必须原样展示，员工认可后用同一请求带 {@link #HEADER}
 * 重试一次，才真正落锤。
 *
 * 摘要由服务端按对象事实生成，助手不能自己编；确认凭据一次性、短 TTL，绑定令牌与对象。
 *
 * 这不是人机证明：令牌持有者（因而模型）看得到 proposalId，也能自行重试。
 * 它的作用是把「提交什么」显式摆在员工面前，并让每次落锤都有可审计的确认凭据；
 * 因此只在测试场景开启，生产必须保持关闭。
 */
@Component
public class ConfirmInChat {

    /** 重试落锤时携带的确认凭据请求头。 */
    public static final String HEADER = "X-RMB-Confirm";

    private static final String PREFIX = "cfm_";

    private static final SecureRandom RANDOM = new SecureRandom();

    private static final Base64.Encoder ENCODER = Base64.getUrlEncoder().withoutPadding();

    /** 待确认摘要里的一行：标签 + 值，按顺序展示。 */
    public record Item(String label, String value) {
    }

    /** 返回给助手的待确认内容：服务端生成，助手原样展示，不得改写。 */
    public record Confirmation(String proposalId, String action, String objectType, long objectId,
            String title, List<Item> items, String expiresAt, String confirmHeader) {
    }

    private record Proposal(String proposalId, String tokenId, String accountId, String action,
            String objectType, long objectId, Instant expiresAt) {
    }

    @Value("${rmb.agent.confirm-in-chat:false}")
    private boolean enabled;

    @Value("${rmb.agent.confirm-in-chat.ttl-seconds:120}")
    private long ttlSeconds;

    private final Map<String, Proposal> proposals = new ConcurrentHashMap<>();

    public boolean enabled() {
        return enabled;
    }

    public long ttlSeconds() {
        return ttlSeconds;
    }

    // 第一次调用：不执行动作，生成待确认摘要。令牌必须具备 confirm 能力（仅开发测试签发）。
    public Confirmation propose(HttpServletRequest request, String action, String objectType, long objectId,
            String title, List<Item> items) {
        AgentTokenService.AgentToken token = requireConfirmToken(request);
        purgeExpired();
        String proposalId = PREFIX + ENCODER.encodeToString(randomBytes());
        Instant expiresAt = Instant.now().plusSeconds(ttlSeconds);
        proposals.put(proposalId, new Proposal(proposalId, token.tokenId(), token.accountId(), action,
                objectType, objectId, expiresAt));
        return new Confirmation(proposalId, action, objectType, objectId, title, List.copyOf(items),
                expiresAt.toString(), HEADER);
    }

    // 第二次调用：消费确认凭据。先移除再校验，保证同一凭据不会被用第二次。
    public void consume(HttpServletRequest request, String action, String objectType, long objectId) {
        AgentTokenService.AgentToken token = requireConfirmToken(request);
        String proposalId = request.getHeader(HEADER);
        if (proposalId == null || proposalId.isBlank()) {
            throw ApiRejection.forbidden("CONFIRMATION_REQUIRED",
                    "这一步需要确认：请先查看待确认内容，再由员工确认");
        }
        Proposal proposal = proposals.remove(proposalId.trim());
        if (proposal == null) {
            throw ApiRejection.forbidden("CONFIRMATION_INVALID",
                    "确认已失效或已被使用，请重新发起确认");
        }
        if (proposal.expiresAt().isBefore(Instant.now())) {
            throw ApiRejection.forbidden("CONFIRMATION_EXPIRED",
                    "确认已过期（" + ttlSeconds + " 秒），请重新发起确认");
        }
        if (!proposal.tokenId().equals(token.tokenId()) || !proposal.accountId().equals(token.accountId())) {
            throw ApiRejection.forbidden("CONFIRMATION_MISMATCH", "确认凭据不属于当前令牌，请重新发起确认");
        }
        if (!proposal.action().equals(action) || !proposal.objectType().equals(objectType)
                || proposal.objectId() != objectId) {
            throw ApiRejection.forbidden("CONFIRMATION_MISMATCH",
                    "确认凭据与本次要办的动作或对象不一致，请重新发起确认");
        }
    }

    // 只有测试令牌带 confirm 能力时才允许走会话内确认
    private AgentTokenService.AgentToken requireConfirmToken(HttpServletRequest request) {
        Object value = request.getAttribute(AuthInterceptor.REQUEST_AGENT_TOKEN);
        AgentTokenService.AgentToken token = value instanceof AgentTokenService.AgentToken t ? t : null;
        if (token == null || !token.scopes().contains(AgentScopes.CONFIRM)) {
            throw ApiRejection.forbidden("CONFIRM_SCOPE_REQUIRED",
                    "会话内确认需要令牌具备 confirm 能力（仅开发测试签发）");
        }
        return token;
    }

    private void purgeExpired() {
        Instant now = Instant.now();
        proposals.values().removeIf(proposal -> proposal.expiresAt().isBefore(now));
    }

    private static byte[] randomBytes() {
        byte[] bytes = new byte[12];
        RANDOM.nextBytes(bytes);
        return bytes;
    }
}
