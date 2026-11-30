package rmb.app.core.token;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

// 助手令牌能力声明：与 @RequiresPermission 分开表达两件事——
// 「这张令牌允许助手做什么」与「代表的人本身有没有这个权限」，两者取交集。
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface RequiresAgentScope {
    String value();
}
