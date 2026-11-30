package rmb.agent;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.ImportResource;

/**
 * 助手通道的启动类（独立进程，默认端口 8082）。
 *
 * 与页面通道装的是同一份领域模型与共享接入层（rmb.app），但只挂载
 * /api/agent/** 这一组控制器；页面控制器不在本进程的类路径上。
 */
@SpringBootApplication(scanBasePackages = {"rmb.app", "rmb.agent"})
@ImportResource("classpath:app-context.xml")
public class AgentApplication {
    public static void main(String[] args) {
        SpringApplication.run(AgentApplication.class, args);
    }
}
