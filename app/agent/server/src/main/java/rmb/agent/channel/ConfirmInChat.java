package rmb.agent.channel;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import jakarta.servlet.http.HttpServletRequest;
import rmb.app.common.ApiRejection;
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
 * 这不是人机证明：持令牌直接调本端点的调用方仍能看到 proposalId 并自行重试。工作台由 Host
 * 保管 proposalId、只把一次性句柄交给浏览器与模型（见 app/agent/dsh 的 confirmations）。
 * 它的作用是把「提交什么」显式摆在员工面前，并把凭据绑定到那次展示的材料上；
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
            String objectType, long objectId, String materialDigest, Instant expiresAt) {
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

    // 第一次调用：不执行动作，生成待确认摘要。凭据绑定当前令牌与账号，跨令牌不可复用；
    // 同时把「摘要里展示的事实 + 决定动作的材料」压成摘要，重试时内容变了就作废。
    public Confirmation propose(HttpServletRequest request, String action, String objectType, long objectId,
            String title, List<Item> items, List<String> material) {
        AgentTokenService.AgentToken token = requireToken(request);
        purgeExpired();
        String proposalId = PREFIX + ENCODER.encodeToString(randomBytes());
        Instant expiresAt = Instant.now().plusSeconds(ttlSeconds);
        proposals.put(proposalId, new Proposal(proposalId, token.tokenId(), token.accountId(), action,
                objectType, objectId, digestOf(action, objectType, objectId, items, material), expiresAt));
        return new Confirmation(proposalId, action, objectType, objectId, title, List.copyOf(items),
                expiresAt.toString(), HEADER);
    }

    // 第二次调用：消费确认凭据。先移除再校验，保证同一凭据不会被用第二次。
    public void consume(HttpServletRequest request, String action, String objectType, long objectId,
            List<Item> items, List<String> material) {
        AgentTokenService.AgentToken token = requireToken(request);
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
        if (!proposal.materialDigest().equals(digestOf(action, objectType, objectId, items, material))) {
            throw ApiRejection.forbidden("CONFIRMATION_MISMATCH",
                    "待确认的内容或材料已发生变化，请重新发起确认");
        }
    }

    /**
     * 摘要的规范表示：动作、对象、员工看过的每一行、以及没进摘要但决定动作的材料。
     * 用「长度:值」的格式避免分隔符歧义；员工改过意见、换过流水组或换了文件都会变。
     */
    static String digestOf(String action, String objectType, long objectId, List<Item> items,
            List<String> material) {
        StringBuilder canonical = new StringBuilder("v1\n");
        field(canonical, action);
        field(canonical, objectType);
        field(canonical, Long.toString(objectId));
        for (Item item : items == null ? List.<Item>of() : items) {
            field(canonical, item.label());
            field(canonical, item.value());
        }
        for (String line : material == null ? List.<String>of() : material) {
            field(canonical, line);
        }
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(canonical.toString().getBytes(
                    java.nio.charset.StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("当前运行时不支持 SHA-256", e);
        }
    }

    private static void field(StringBuilder out, String value) {
        String text = value == null ? "" : value;
        out.append(text.length()).append(':').append(text).append('\n');
    }

    // 会话内确认不要求 confirm 能力：确认边界由 rmb.agent.confirm-in-chat 开关与「先看摘要再重试」保证，
    // 凭据只用于绑定令牌与账号
    private AgentTokenService.AgentToken requireToken(HttpServletRequest request) {
        Object value = request.getAttribute(AuthInterceptor.REQUEST_AGENT_TOKEN);
        AgentTokenService.AgentToken token = value instanceof AgentTokenService.AgentToken t ? t : null;
        if (token == null) {
            throw ApiRejection.forbidden("CONFIRM_TOKEN_REQUIRED", "会话内确认需要有效的助手令牌");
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
