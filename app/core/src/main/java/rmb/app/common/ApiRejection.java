package rmb.app.common;

import java.util.Map;

// 应用层可预期的业务拒绝：携带 HTTP 状态与稳定错误码，文案面向用户（中文）。
// 用于前置校验（如账号标识已占用、密码不达强度），领域 Assert 仍作为兜底。
// data 是可选的机器可读负载（如「这一步需要确认」的待确认内容），没有时响应仍是 {code, message}。
public class ApiRejection extends RuntimeException {

    private final int status;
    private final String code;
    private final Map<String, Object> data;

    private ApiRejection(int status, String code, String message, Map<String, Object> data) {
        super(message);
        this.status = status;
        this.code = code;
        this.data = data;
    }

    public static ApiRejection badRequest(String code, String message) {
        return new ApiRejection(400, code, message, null);
    }

    public static ApiRejection notFound(String code, String message) {
        return new ApiRejection(404, code, message, null);
    }

    public static ApiRejection forbidden(String code, String message) {
        return new ApiRejection(403, code, message, null);
    }

    // 非 400/403/404 的场景（如 428 需要先确认），并允许附带结构化数据
    public static ApiRejection of(int status, String code, String message, Map<String, Object> data) {
        return new ApiRejection(status, code, message, data);
    }

    public int getStatus() {
        return status;
    }

    public String getCode() {
        return code;
    }

    public Map<String, Object> getData() {
        return data;
    }
}
