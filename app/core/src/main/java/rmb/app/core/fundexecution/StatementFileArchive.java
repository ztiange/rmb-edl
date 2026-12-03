package rmb.app.core.fundexecution;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Date;
import java.util.HexFormat;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * 导入原件的留存（UC-13-01 后置条件「保留原始内容」的追溯面）。
 *
 * 导入以文件为事实来源：解析在服务端做，上传的字节除了解析结果之外还要留一份，
 * 事后能回答「这批流水是按哪份文件、哪次上传入库的」。检索键就是批次 id，
 * 目录约定 {@code <root>/<批次 id>/<原文件名>} + {@code metadata.json}（哈希、大小、抬头账号、导入人、时间），
 * 不需要在领域模型里再加一个文件实体。
 *
 * 留存失败不阻断导入：业务事实已经入库，落盘是取证面；失败只记警告，由运维从日志发现。
 * 目录可用 {@code app.fund.statement-archive-dir} 配置，缺省 {@code ~/.rmb/statement-archive}。
 */
@Component
public class StatementFileArchive {

    private static final Logger log = LoggerFactory.getLogger(StatementFileArchive.class);

    private final Path root;

    public StatementFileArchive(@Value("${app.fund.statement-archive-dir:}") String configured) {
        this.root = configured == null || configured.isBlank()
                ? Path.of(System.getProperty("user.home"), ".rmb", "statement-archive")
                : Path.of(configured.trim());
    }

    /**
     * 留存一次成功受理的导入原件。
     *
     * @param batchId    批次 id，检索键；为空（受理前拒绝、未建批次）时不留存
     * @param fileName   上传时的原始文件名
     * @param bytes      上传的原始字节
     * @param accountNo  文件抬头账号
     * @param importedBy 导入人工号
     * @return 落盘文件路径；未留存或失败时为 null
     */
    public Path archive(Long batchId, String fileName, byte[] bytes, String accountNo, String importedBy) {
        if (batchId == null || bytes == null || bytes.length == 0) {
            return null;
        }
        String name = fileName == null || fileName.isBlank() ? "statement" : fileName.trim();
        try {
            Path directory = root.resolve(String.valueOf(batchId));
            Files.createDirectories(directory);
            Path target = directory.resolve(safeFileName(name));
            Files.write(target, bytes);
            Files.writeString(directory.resolve("metadata.json"), metadata(name, bytes, accountNo, importedBy),
                    StandardCharsets.UTF_8);
            return target;
        } catch (IOException | RuntimeException e) {
            log.warn("流水原件留存失败（批次 {}，文件 {}）：{}", batchId, name, e.toString());
            return null;
        }
    }

    /** 归档根目录：状态查询与运维排查用。 */
    public Path root() {
        return root;
    }

    // 原文件名可能带路径分隔符或控制字符：只留文件名本身，其余替换掉，避免写出归档目录。
    private String safeFileName(String name) {
        String base = name.replace('\\', '/');
        int slash = base.lastIndexOf('/');
        if (slash >= 0) {
            base = base.substring(slash + 1);
        }
        String cleaned = base.replaceAll("[\\p{Cntrl}]", "_").trim();
        return cleaned.isEmpty() ? "statement" : cleaned;
    }

    private String metadata(String fileName, byte[] bytes, String accountNo, String importedBy) {
        return "{\n"
                + "  \"fileName\": " + quote(fileName) + ",\n"
                + "  \"sha256\": " + quote(sha256Of(bytes)) + ",\n"
                + "  \"size\": " + bytes.length + ",\n"
                + "  \"accountNo\": " + quote(accountNo) + ",\n"
                + "  \"importedBy\": " + quote(importedBy) + ",\n"
                + "  \"archivedAt\": " + quote(new Date().toInstant().toString()) + "\n"
                + "}\n";
    }

    private String sha256Of(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException e) {
            return null;
        }
    }

    private String quote(String value) {
        if (value == null) {
            return "null";
        }
        return "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }
}
