package rmb.app.bootstrap;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * 首个管理员的受控首启引导（Q1 裁决、REV-AC-10）的触发点：应用启动时执行一次。
 *
 * <p>只有页面通道负责引导（{@code app.channel=web}）：两个通道指向同一个库，
 * 助手通道重复执行只会制造首启竞态。引导内容见 {@link AdminProvisioner}。
 *
 * <p>本类不受 profile 限制——这正是 REV-AC-10 修正的问题：管理员必须先于任何业务存在，
 * 生产与开发一样需要它，否则全新库没有任何账号，自举无从开始。
 */
@Component
@ConditionalOnProperty(name = "app.channel", havingValue = "web", matchIfMissing = true)
public class AdminBootstrap implements CommandLineRunner {

    @Autowired
    private AdminProvisioner provisioner;

    // 默认执行。仅用于测试或特殊部署需要「库里一个账号都没有」时关闭；
    // 生产环境不要关——关掉就等于回到 REV-AC-10 修正之前的自举死锁。
    @Value("${app.admin.bootstrap:true}")
    private boolean enabled;

    @Override
    public void run(String... args) {
        if (!enabled) {
            return;
        }
        provisioner.ensureAdminAccount();
    }
}
