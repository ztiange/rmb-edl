package rmb.app.core.token;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/**
 * 助手访问令牌（接入层凭证，不是领域概念）。
 *
 * 只存哈希：明文只在签发响应里出现一次。时间统一用 epoch 毫秒，
 * 避免 Instant 在 HSQLDB / MySQL 之间的时区语义差异。
 */
@Entity
@Table(name = "rmb_agent_access_token")
public class AgentAccessToken {

    @Id
    @Column(length = 32)
    private String tokenId;

    @Column(nullable = false, length = 32)
    private String accountId;

    @Column(nullable = false, length = 64, unique = true)
    private String tokenHash;

    /** 逗号分隔的能力码；当前只有 read。 */
    @Column(nullable = false, length = 128)
    private String scopes;

    @Column(length = 128)
    private String agentSessionId;

    @Column(nullable = false)
    private long issuedAt;

    @Column(nullable = false)
    private long expiresAt;

    private Long lastUsedAt;

    private Long revokedAt;

    public String getTokenId() {
        return tokenId;
    }

    public void setTokenId(String tokenId) {
        this.tokenId = tokenId;
    }

    public String getAccountId() {
        return accountId;
    }

    public void setAccountId(String accountId) {
        this.accountId = accountId;
    }

    public String getTokenHash() {
        return tokenHash;
    }

    public void setTokenHash(String tokenHash) {
        this.tokenHash = tokenHash;
    }

    public String getScopes() {
        return scopes;
    }

    public void setScopes(String scopes) {
        this.scopes = scopes;
    }

    public String getAgentSessionId() {
        return agentSessionId;
    }

    public void setAgentSessionId(String agentSessionId) {
        this.agentSessionId = agentSessionId;
    }

    public long getIssuedAt() {
        return issuedAt;
    }

    public void setIssuedAt(long issuedAt) {
        this.issuedAt = issuedAt;
    }

    public long getExpiresAt() {
        return expiresAt;
    }

    public void setExpiresAt(long expiresAt) {
        this.expiresAt = expiresAt;
    }

    public Long getLastUsedAt() {
        return lastUsedAt;
    }

    public void setLastUsedAt(Long lastUsedAt) {
        this.lastUsedAt = lastUsedAt;
    }

    public Long getRevokedAt() {
        return revokedAt;
    }

    public void setRevokedAt(Long revokedAt) {
        this.revokedAt = revokedAt;
    }
}
