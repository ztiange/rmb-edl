package rmb.app.common.audit;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.ContentCachingRequestWrapper;
import org.springframework.web.util.ContentCachingResponseWrapper;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import rmb.app.auth.RequestAttributes;
import rmb.domain.accessctl.Account;

/**
 * REST 审计：一次 HTTP 调用产生一条记录（开始/结束时间、请求体、响应体、调用者）。
 *
 * 用 Spring 自带的两件套而不是自己包 ServletInputStream：
 * - {@link ContentCachingRequestWrapper}：下游（Jackson）读走请求体后仍能回读；
 * - {@link ContentCachingResponseWrapper}：在写回客户端之前拿到响应体。
 *
 * 审计点的位置有意放在最外层（filter），因为只有这里能看到**全部**调用：
 * 包括未登录、被权限拒绝、参数错误、以及没有对应领域命令的读请求。
 * 路径与通道信息在这里是可靠的；业务语义（谁审批、谁声明）仍由领域模型承载。
 */
@Component
@Order(Integer.MIN_VALUE)
public class RestAuditFilter extends OncePerRequestFilter {

    /** 本进程服务的通道（web / agent），由各通道的 application.properties 声明。 */
    @Value("${app.channel:web}")
    private String channel;

    /** 请求体/响应体各自最多记录的字节数，超出截断并标注。 */
    private static final int MAX_BODY_BYTES = Integer.getInteger("app.audit.max-body-bytes", 8192);

    /** 静态资源与预检请求不产生审计记录（它们不是业务调用）。 */
    private static final Set<String> SKIP_PREFIXES = Set.of("/assets/", "/static/", "/favicon");

    /** 口令类字段一律脱敏，避免审计文件本身成为凭据泄漏源。 */
    private static final Pattern SECRET_JSON = Pattern.compile(
            "(\"(?:password|oldPassword|newPassword|token|secret)\"\\s*:\\s*)\"[^\"]*\"");

    private final RestAuditLog auditLog;

    public RestAuditFilter(RestAuditLog auditLog) {
        this.auditLog = auditLog;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (!auditLog.enabled() || shouldSkip(request)) {
            chain.doFilter(request, response);
            return;
        }

        ContentCachingRequestWrapper cachedRequest = new ContentCachingRequestWrapper(request, MAX_BODY_BYTES);
        ContentCachingResponseWrapper cachedResponse = new ContentCachingResponseWrapper(response);

        String requestId = request.getHeader("X-Request-Id");
        if (requestId == null || requestId.isBlank()) {
            requestId = UUID.randomUUID().toString();
        }
        Instant startedAt = Instant.now();
        long startedNanos = System.nanoTime();
        cachedResponse.setHeader("X-Request-Id", requestId);
        MDC.put("requestId", requestId);

        boolean failed = false;
        try {
            chain.doFilter(cachedRequest, cachedResponse);
        } catch (ServletException | IOException | RuntimeException e) {
            failed = true;
            throw e;
        } finally {
            try {
                record(cachedRequest, cachedResponse, requestId, startedAt, startedNanos, failed);
            } finally {
                // 必须把缓存的响应体写回客户端，否则响应为空
                cachedResponse.copyBodyToResponse();
                MDC.remove("requestId");
            }
        }
    }

    private void record(ContentCachingRequestWrapper request, ContentCachingResponseWrapper response,
            String requestId, Instant startedAt, long startedNanos, boolean failed) {
        long durationMs = (System.nanoTime() - startedNanos) / 1_000_000L;
        int status = failed ? 500 : response.getStatus();
        auditLog.append(new RestAuditRecord(
                requestId,
                startedAt.toString(),
                Instant.now().toString(),
                durationMs,
                request.getMethod(),
                request.getRequestURI(),
                request.getQueryString(),
                status,
                accountIdOf(request),
                channelOf(request),
                agentSessionOf(request),
                agentTokenIdOf(request),
                bodyOf(request.getContentAsByteArray(), request.getContentType()),
                bodyOf(response.getContentAsByteArray(), response.getContentType())));
    }

    /**
     * 调用者：取 AuthInterceptor 在会话校验后放下的账号；未通过鉴权时为 null。
     * 这里只记账号标识，不复制权限集合——权限是执行时判定结果，不是审计字段。
     */
    private String accountIdOf(HttpServletRequest request) {
        Object account = request.getAttribute(RequestAttributes.ACCOUNT);
        if (account instanceof Account value) {
            return value.getAccountId();
        }
        HttpSession session = request.getSession(false);
        if (session == null) {
            return null;
        }
        Object sessionAccount = session.getAttribute(RequestAttributes.SESSION_ACCOUNT_ID);
        return sessionAccount instanceof String value ? value : null;
    }

    /**
     * 调用通道：由本进程的 {@code app.channel} 声明（web / agent），不靠路径猜——
     * 双进程里一个进程只服务一个通道。批处理等脚本可用请求头显式覆盖。
     */
    private String channelOf(HttpServletRequest request) {
        String declared = request.getHeader("X-Audit-Channel");
        if (declared != null && !declared.isBlank()) {
            return declared;
        }
        return channel;
    }

    // 助手会话标识：令牌里签发时绑定，由助手门禁放进请求属性；没有令牌时才看头（兼容批处理/夹具）。
    private String agentSessionOf(HttpServletRequest request) {
        Object fromToken = request.getAttribute(AuditContext.AGENT_SESSION_ID);
        if (fromToken instanceof String value && !value.isBlank()) {
            return value;
        }
        String session = request.getHeader("X-Agent-Session");
        return session == null || session.isBlank() ? null : session;
    }

    private String agentTokenIdOf(HttpServletRequest request) {
        Object value = request.getAttribute(AuditContext.AGENT_TOKEN_ID);
        return value instanceof String tokenId && !tokenId.isBlank() ? tokenId : null;
    }

    /**
     * 请求/响应体：JSON 按字符串记录；multipart 只记元信息，绝不把文件内容写进审计；
     * 超过上限截断并标注长度，避免大响应把审计文件撑爆。
     */
    private String bodyOf(byte[] body, String contentType) {
        if (body == null || body.length == 0) {
            return null;
        }
        if (contentType != null && contentType.toLowerCase().contains("multipart/form-data")) {
            return "{\"multipart\":true,\"bytes\":" + body.length + "}";
        }
        int length = Math.min(body.length, MAX_BODY_BYTES);
        String text = new String(body, 0, length, StandardCharsets.UTF_8);
        text = SECRET_JSON.matcher(text).replaceAll("$1\"***\"");
        if (body.length > MAX_BODY_BYTES) {
            text = text + "…(truncated,total=" + body.length + "B)";
        }
        return text;
    }

    private boolean shouldSkip(HttpServletRequest request) {
        String path = request.getRequestURI();
        if (SKIP_PREFIXES.stream().anyMatch(path::startsWith)) {
            return true;
        }
        return "OPTIONS".equalsIgnoreCase(request.getMethod());
    }
}
