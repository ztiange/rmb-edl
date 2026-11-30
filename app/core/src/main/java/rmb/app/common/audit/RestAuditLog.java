package rmb.app.common.audit;

import java.io.BufferedWriter;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.LocalDate;
import java.time.ZoneId;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import jakarta.annotation.PreDestroy;

/**
 * 审计落盘：按天一个 JSONL 文件，一行一条调用。
 *
 * 选择旁路追加而不是写业务库：
 * - 审计失败不得回滚业务（写放款却因为审计表满而失败，是不可接受的）；
 * - 一行一条、追加写，天然可 grep、可离线归档；
 * - 需要查询时再进读模型或导入分析库，不让审计表成为领域依赖。
 *
 * 这里手写 JSON 而不复用容器里的 Jackson：审计行只有扁平字段，
 * 自己拼比依赖某个具体 Jackson 版本（2/3 混装时的 record 支持差异）更稳。
 * 代价是必须自己处理转义——见 {@link #escape(String)}。
 */
@Component
public class RestAuditLog {

    private static final Logger log = LoggerFactory.getLogger(RestAuditLog.class);
    private static final ZoneId ZONE = ZoneId.systemDefault();

    @Value("${app.audit.enabled:true}")
    private boolean enabled;

    @Value("${app.audit.file:logs/rest-audit.jsonl}")
    private String file;

    private BufferedWriter writer;
    private LocalDate writingFor;

    public boolean enabled() {
        return enabled;
    }

    public void append(RestAuditRecord record) {
        try {
            write(record);
        } catch (IOException | RuntimeException e) {
            // 审计写失败只告警，不影响已经完成的业务调用
            log.warn("REST 审计写入失败（业务结果不受影响）：{}", e.toString());
        }
    }

    private void write(RestAuditRecord record) throws IOException {
        LocalDate today = LocalDate.now(ZONE);
        if (writer == null || !today.equals(writingFor)) {
            closeWriter();
            Path path = Path.of(file);
            if (path.getParent() != null) {
                Files.createDirectories(path.getParent());
            }
            writer = Files.newBufferedWriter(path, StandardCharsets.UTF_8,
                    StandardOpenOption.CREATE, StandardOpenOption.APPEND);
            writingFor = today;
        }
        writer.write(toJson(record));
        writer.newLine();
        writer.flush();
    }

    /** 扁平记录手写 JSON：字段固定、无嵌套，转义规则集中在一处。 */
    static String toJson(RestAuditRecord r) {
        StringBuilder sb = new StringBuilder(320).append('{');
        field(sb, "requestId", r.requestId()).append(',');
        field(sb, "startedAt", r.startedAt()).append(',');
        field(sb, "finishedAt", r.finishedAt()).append(',');
        number(sb, "durationMs", r.durationMs()).append(',');
        field(sb, "method", r.method()).append(',');
        field(sb, "path", r.path()).append(',');
        field(sb, "query", r.query()).append(',');
        number(sb, "status", r.status()).append(',');
        field(sb, "accountId", r.accountId()).append(',');
        field(sb, "channel", r.channel()).append(',');
        field(sb, "agentSessionId", r.agentSessionId()).append(',');
        field(sb, "agentTokenId", r.agentTokenId()).append(',');
        field(sb, "payload", r.payload()).append(',');
        field(sb, "result", r.result());
        return sb.append('}').toString();
    }

    private static StringBuilder field(StringBuilder sb, String name, String value) {
        sb.append('"').append(name).append('"').append(':');
        if (value == null) {
            return sb.append("null");
        }
        sb.append('"').append(escape(value)).append('"');
        return sb;
    }

    private static StringBuilder number(StringBuilder sb, String name, long value) {
        return sb.append('"').append(name).append("\":").append(value);
    }

    /** JSON 字符串转义：控制字符走 \\u，其余按 JSON 规定。 */
    private static String escape(String raw) {
        StringBuilder out = new StringBuilder(raw.length() + 16);
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            switch (c) {
                case '"' -> out.append("\\\"");
                case '\\' -> out.append("\\\\");
                case '\n' -> out.append("\\n");
                case '\r' -> out.append("\\r");
                case '\t' -> out.append("\\t");
                case '\b' -> out.append("\\b");
                case '\f' -> out.append("\\f");
                default -> {
                    if (c < 0x20) {
                        out.append(String.format("\\u%04x", (int) c));
                    } else {
                        out.append(c);
                    }
                }
            }
        }
        return out.toString();
    }

    private void closeWriter() {
        if (writer == null) {
            return;
        }
        try {
            writer.close();
        } catch (IOException e) {
            log.debug("关闭审计文件失败：{}", e.toString());
        }
        writer = null;
    }

    @PreDestroy
    public void shutdown() {
        closeWriter();
    }
}
