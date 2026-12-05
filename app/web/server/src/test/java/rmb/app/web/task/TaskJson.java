package rmb.app.web.task;

import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 统一任务清单的读数辅助：清单一行一个任务，按任务类型定位行再取该行自己的 taskId。
 */
public final class TaskJson {

    private TaskJson() {
    }

    public static long taskId(String json, String taskType) {
        int at = json.indexOf("\"taskType\":\"" + taskType + "\"");
        assertTrue(at >= 0, "任务清单里应有 " + taskType + "：" + json);
        int idAt = json.lastIndexOf("\"taskId\":", at);
        assertTrue(idAt >= 0, "任务行应带 taskId：" + json);
        int start = idAt + "\"taskId\":".length();
        int end = start;
        while (end < json.length() && Character.isDigit(json.charAt(end))) {
            end++;
        }
        assertTrue(end > start, "taskId 不应为空：" + json);
        return Long.parseLong(json.substring(start, end));
    }
}
