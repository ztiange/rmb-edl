package rmb.app.common;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import com.uniquesoft.gwt.shared.validation.ValidationException;
import com.uniquesoft.gwt.shared.validation.ValidationErrorItem;

import edu.fudan.langlab.domain.statemachine.InvalidStateException;

// 领域 Assert（Validates.Assert → ValidationException）与状态机拒绝统一映射 400，
// 文案直接透传领域消息，不另造（架构文档 §4）。
@RestControllerAdvice
public class ApiExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    // 应用层前置校验拒绝：错误码稳定、文案已面向用户。
    // 需要先确认的动作会附带 confirmation（服务端生成的待确认内容），其余拒绝仍是 {code, message}。
    @ExceptionHandler(ApiRejection.class)
    public ResponseEntity<Map<String, Object>> onRejection(ApiRejection e) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("code", e.getCode());
        body.put("message", e.getMessage());
        if (e.getData() != null) {
            body.putAll(e.getData());
        }
        return ResponseEntity.status(e.getStatus()).body(body);
    }

    @ExceptionHandler(ValidationException.class)
    public ResponseEntity<Map<String, String>> onValidation(ValidationException e) {
        String message = e.getErrors() == null ? e.getMessage()
                : e.getErrors().stream().map(ValidationErrorItem::getMessage)
                        .collect(Collectors.joining("；"));
        return ResponseEntity.badRequest().body(Map.of("code", "BUSINESS_REJECTED", "message", message));
    }

    // 状态机拒绝无迁移的动作：这是当前状态不允许的业务操作，不是服务器错误
    @ExceptionHandler(InvalidStateException.class)
    public ResponseEntity<Map<String, String>> onInvalidState(InvalidStateException e) {
        return ResponseEntity.badRequest()
                .body(Map.of("code", "BUSINESS_REJECTED", "message", "当前状态不允许该操作"));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<Map<String, String>> onBadBody(HttpMessageNotReadableException e) {
        return ResponseEntity.badRequest().body(Map.of("code", "BAD_REQUEST", "message", "请求体缺失或格式错误"));
    }

    // 未命中的 /api 路径由静态资源处理器抛 NoResourceFoundException：这是路由不存在而非服务器错误
    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<Map<String, String>> onNotFound(NoResourceFoundException e) {
        return ResponseEntity.status(404).body(Map.of("code", "NOT_FOUND", "message", "接口不存在"));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, String>> onUnexpected(Exception e) {
        log.error("未处理异常", e);
        return ResponseEntity.status(500).body(Map.of("code", "INTERNAL", "message", "系统内部错误"));
    }
}