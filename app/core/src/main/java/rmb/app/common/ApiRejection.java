package rmb.app.common;

// 应用层可预期的业务拒绝：携带 HTTP 状态与稳定错误码，文案面向用户（中文）。
// 用于前置校验（如账号标识已占用、密码不达强度），领域 Assert 仍作为兜底。
public class ApiRejection extends RuntimeException {

    private final int status;
    private final String code;

    private ApiRejection(int status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }

    public static ApiRejection badRequest(String code, String message) {
        return new ApiRejection(400, code, message);
    }

    public static ApiRejection notFound(String code, String message) {
        return new ApiRejection(404, code, message);
    }

    public static ApiRejection forbidden(String code, String message) {
        return new ApiRejection(403, code, message);
    }

    public int getStatus() {
        return status;
    }

    public String getCode() {
        return code;
    }
}
