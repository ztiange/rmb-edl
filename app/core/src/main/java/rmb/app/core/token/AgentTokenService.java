package rmb.app.core.token;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.Objects;
import java.util.Set;

import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import jakarta.persistence.TypedQuery;

/**
 * 助手访问令牌：页面通道签发，助手通道校验。
 *
 * 两个通道是两个进程，令牌状态因此落库而不是放内存——撤销、过期与停用账号
 * 必须在两个进程上看到同一个结论。令牌只存哈希，明文只在签发响应里出现一次。
 *
 * 令牌永远只是「员工本人权限的子集」：scopes 表达助手这一侧的能力上限，
 * 代表的人本身有没有该权限仍由各通道的权限判定在每次请求时执行。
 */
@Component
public class AgentTokenService {

    /** 对外可见的令牌元数据；不含明文。 */
    public record AgentToken(String tokenId, String accountId, Set<String> scopes,
            String agentSessionId, Instant issuedAt, Instant expiresAt, Instant lastUsedAt) {
    }

    /** 签发结果：明文只在这一刻返回，之后无法再取。 */
    public record Issued(AgentToken token, String rawToken) {
    }

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Base64.Encoder ENCODER = Base64.getUrlEncoder().withoutPadding();
    private static final String PREFIX = "agt_";

    @PersistenceContext
    private EntityManager entityManager;

    @Transactional
    public Issued issue(String accountId, Set<String> scopes, String agentSessionId, Duration ttl) {
        Objects.requireNonNull(accountId, "accountId");
        if (ttl == null || ttl.isZero() || ttl.isNegative()) {
            throw new IllegalArgumentException("令牌有效期必须为正");
        }
        Set<String> effective = scopes == null || scopes.isEmpty() ? Set.of(AgentScopes.READ) : Set.copyOf(scopes);
        if (effective.contains(AgentScopes.MANAGEMENT_READ) && !effective.contains(AgentScopes.READ)) {
            throw new IllegalArgumentException("管理读取令牌必须同时包含 read");
        }
        Instant now = Instant.now();
        String rawToken = PREFIX + randomToken(32);

        AgentAccessToken row = new AgentAccessToken();
        row.setTokenId(randomToken(9));
        row.setAccountId(accountId);
        row.setTokenHash(sha256(rawToken));
        row.setScopes(String.join(",", effective));
        row.setAgentSessionId(blankToNull(agentSessionId));
        row.setIssuedAt(now.toEpochMilli());
        row.setExpiresAt(now.plus(ttl).toEpochMilli());
        entityManager.persist(row);

        return new Issued(toRecord(row), rawToken);
    }

    /** 校验明文令牌：不存在、已撤销或已过期返回 null；有效则记录最近使用时间。 */
    @Transactional
    public AgentToken resolve(String rawToken) {
        if (rawToken == null || rawToken.isBlank()) {
            return null;
        }
        TypedQuery<AgentAccessToken> query = entityManager.createQuery(
                "from AgentAccessToken t where t.tokenHash = :hash", AgentAccessToken.class);
        query.setParameter("hash", sha256(rawToken.trim()));
        List<AgentAccessToken> rows = query.getResultList();
        if (rows.isEmpty()) {
            return null;
        }
        AgentAccessToken row = rows.get(0);
        Instant now = Instant.now();
        if (row.getRevokedAt() != null || now.toEpochMilli() >= row.getExpiresAt()) {
            return null;
        }
        row.setLastUsedAt(now.toEpochMilli());
        return toRecord(row);
    }

    /** 某账号当前有效的令牌；按签发时间倒序。 */
    @Transactional(readOnly = true)
    public List<AgentToken> listOf(String accountId) {
        TypedQuery<AgentAccessToken> query = entityManager.createQuery(
                "from AgentAccessToken t where t.accountId = :accountId and t.revokedAt is null",
                AgentAccessToken.class);
        query.setParameter("accountId", accountId);
        List<AgentToken> tokens = new ArrayList<>();
        for (AgentAccessToken row : query.getResultList()) {
            tokens.add(toRecord(row));
        }
        tokens.sort(Comparator.comparing(AgentToken::issuedAt).reversed());
        return tokens;
    }

    /** 撤销只对令牌所属账号生效；不存在或不属于该账号一律按不存在处理。 */
    @Transactional
    public boolean revoke(String accountId, String tokenId) {
        AgentAccessToken row = entityManager.find(AgentAccessToken.class, tokenId);
        if (row == null || !row.getAccountId().equals(accountId) || row.getRevokedAt() != null) {
            return false;
        }
        row.setRevokedAt(Instant.now().toEpochMilli());
        return true;
    }

    private static AgentToken toRecord(AgentAccessToken row) {
        Set<String> scopes = row.getScopes() == null || row.getScopes().isBlank()
                ? Set.of()
                : Set.of(row.getScopes().split(","));
        return new AgentToken(row.getTokenId(), row.getAccountId(), scopes, row.getAgentSessionId(),
                Instant.ofEpochMilli(row.getIssuedAt()), Instant.ofEpochMilli(row.getExpiresAt()),
                row.getLastUsedAt() == null ? null : Instant.ofEpochMilli(row.getLastUsedAt()));
    }

    private static String blankToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private static String randomToken(int bytes) {
        byte[] buffer = new byte[bytes];
        RANDOM.nextBytes(buffer);
        return ENCODER.encodeToString(buffer);
    }

    private static String sha256(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 不可用", e);
        }
    }
}
