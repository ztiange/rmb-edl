package rmb.app.auth;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

// 受保护动作声明：resource/action 码与 accessctl 的 RBAC 配置一致，
// 拦截器在执行前调 RbacService.isAllowed 判定（架构文档 §4）。
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface RequiresPermission {
    String resource();
    String action();
}
