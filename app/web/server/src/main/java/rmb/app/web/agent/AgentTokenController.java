package rmb.app.web.agent;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import rmb.app.auth.SessionSystemUserService;
import rmb.app.common.ApiRejection;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.AgentTokenService;


/**
 * 助手令牌管理：员工在自己的会话里签发、查看与撤销。
 *
 * 这是人工通道的端点（session + CSRF），不是助手 API；助手拿到的明文令牌
 * 只在签发响应里出现一次，之后只能撤销，不能再次读取。
 */
@RestController
@RequestMapping("/api/agent-tokens")
public class AgentTokenController {

    private static final int DEFAULT_TTL_SECONDS = 900;
    private static final int MIN_TTL_SECONDS = 60;
    private static final int MAX_TTL_SECONDS = 3600;
    private static final int MAX_SESSION_ID_LENGTH = 128;

    public record IssueRequest(List<String> scopes, Integer ttlSeconds, String agentSessionId) {
    }

    public record IssuedTokenDto(String token, String tokenId, String accountId, List<String> scopes,
            String agentSessionId, String issuedAt, String expiresAt) {
    }

    public record TokenSummaryDto(String tokenId, List<String> scopes, String agentSessionId,
            String issuedAt, String expiresAt, String lastUsedAt) {
    }

    @Autowired
    private AgentTokenService tokenService;

    @Autowired
    private SessionSystemUserService systemUserService;

    @PostMapping
    public IssuedTokenDto issue(@RequestBody(required = false) IssueRequest request) {
        String accountId = requireAccountId();
        Set<String> scopes = scopesOf(request);
        String agentSessionId = sessionIdOf(request);
        AgentTokenService.Issued issued = tokenService.issue(accountId, scopes, agentSessionId,
                Duration.ofSeconds(ttlOf(request)));
        AgentTokenService.AgentToken token = issued.token();
        return new IssuedTokenDto(issued.rawToken(), token.tokenId(), token.accountId(),
                List.copyOf(token.scopes()), token.agentSessionId(),
                token.issuedAt().toString(), token.expiresAt().toString());
    }

    @GetMapping
    public List<TokenSummaryDto> list() {
        String accountId = requireAccountId();
        List<TokenSummaryDto> tokens = new ArrayList<>();
        for (AgentTokenService.AgentToken token : tokenService.listOf(accountId)) {
            tokens.add(new TokenSummaryDto(token.tokenId(), List.copyOf(token.scopes()), token.agentSessionId(),
                    token.issuedAt().toString(), token.expiresAt().toString(),
                    token.lastUsedAt() == null ? null : token.lastUsedAt().toString()));
        }
        return tokens;
    }

    @DeleteMapping("/{tokenId}")
    public void revoke(@PathVariable String tokenId) {
        if (!tokenService.revoke(requireAccountId(), tokenId)) {
            throw ApiRejection.notFound("AGENT_TOKEN_NOT_FOUND", "助手令牌不存在或不属于当前账号");
        }
    }

    private String requireAccountId() {
        String accountId = systemUserService.currentAccountId();
        if (accountId == null) {
            throw ApiRejection.forbidden("UNAUTHENTICATED", "未登录");
        }
        return accountId;
    }

    private Set<String> scopesOf(IssueRequest request) {
        if (request == null || request.scopes() == null || request.scopes().isEmpty()) {
            return Set.of(AgentScopes.READ);
        }
        Set<String> scopes = new LinkedHashSet<>();
        for (String scope : request.scopes()) {
            String value = scope == null ? "" : scope.trim();
            if (!AgentScopes.ALL.contains(value)) {
                throw ApiRejection.badRequest("AGENT_SCOPE_UNKNOWN", "不支持的助手能力：" + value);
            }
            scopes.add(value);
        }
        return scopes;
    }

    private int ttlOf(IssueRequest request) {
        Integer requested = request == null ? null : request.ttlSeconds();
        int ttl = requested == null ? DEFAULT_TTL_SECONDS : requested;
        if (ttl < MIN_TTL_SECONDS || ttl > MAX_TTL_SECONDS) {
            throw ApiRejection.badRequest("AGENT_TOKEN_TTL_INVALID",
                    "令牌有效期须在 " + MIN_TTL_SECONDS + "–" + MAX_TTL_SECONDS + " 秒之间");
        }
        return ttl;
    }

    private String sessionIdOf(IssueRequest request) {
        String value = request == null || request.agentSessionId() == null ? null : request.agentSessionId().trim();
        if (value == null || value.isEmpty()) {
            return null;
        }
        if (value.length() > MAX_SESSION_ID_LENGTH) {
            throw ApiRejection.badRequest("AGENT_SESSION_INVALID",
                    "助手会话标识过长（上限 " + MAX_SESSION_ID_LENGTH + " 字符）");
        }
        return value;
    }
}
