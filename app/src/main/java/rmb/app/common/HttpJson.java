package rmb.app.common;

import java.io.IOException;

import jakarta.servlet.http.HttpServletResponse;

// 统一错误契约：{ code, message }（架构文档 §4）。
public final class HttpJson {

    private HttpJson() {
    }

    public static void writeError(HttpServletResponse response, int status, String code, String message)
            throws IOException {
        response.setStatus(status);
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write("{\"code\":\"" + escape(code) + "\",\"message\":\"" + escape(message) + "\"}");
    }

    private static String escape(String s) {
        if (s == null) {
            return "";
        }
        return s.replace("\\", "\\\\").replace("\"", "\\\"")
                .replace("\n", "\\n").replace("\r", "\\r").replace("\t", "\\t");
    }
}