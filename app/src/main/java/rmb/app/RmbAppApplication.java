package rmb.app;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.ImportResource;

// Boot 只管 web 与启动；数据源 / EMF / 事务 / 领域 bean 经 app-context.xml 装配
// （蓝图 = domain 测试上下文，含 objectFactory 事务代理与 pf 注入器）。
@SpringBootApplication
@ImportResource("classpath:app-context.xml")
public class RmbAppApplication {
    public static void main(String[] args) {
        SpringApplication.run(RmbAppApplication.class, args);
    }
}