package rmb.agent.channel;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * 助手通道的 MVC 装配：Bearer 令牌门禁。
 *
 * 本进程只有令牌这一条门，且只守 /api/agent/**；页面通道的会话门禁
 * 不在这里，也不需要用路径前缀去排除——两个通道是两个进程。
 */
@Configuration
public class WebConfig implements WebMvcConfigurer {

    @Autowired
    private AuthInterceptor agentAuthInterceptor;

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(agentAuthInterceptor).addPathPatterns("/api/agent/**");
    }
}
