package rmb.app;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.ImportResource;

/**
 * 页面通道的启动类（独立进程，默认端口 8081）。
 *
 * 只装页面入口需要的组件：rmb.app 下的共享接入层与页面控制器。
 * 助手通道是另一个进程，不在这里，也不被这里的类路径看见。
 */
@SpringBootApplication(scanBasePackages = "rmb.app")
@ImportResource("classpath:app-context.xml")
public class WebApplication {
    public static void main(String[] args) {
        SpringApplication.run(WebApplication.class, args);
    }
}
