package rmb.app.config;

import java.util.Objects;

import org.springframework.context.ApplicationListener;
import org.springframework.context.event.ContextRefreshedEvent;
import org.springframework.stereotype.Component;

import edu.fudan.langlab.domain.updater.UpdateServie;
import edu.fudan.langlab.domain.updater.UpgradeExecutor;

// 升级链收敛执行：运行时 UpgradeExecutor 只在容器刷新时按 Spring 注入顺序遍历一次全部升级器，
// 版本闸门却要求「当前版本 == 本段 from」。全新库（含测试用内存库）里后段升级器可能先于前段
// 被遍历而空转，进程内没有第二次机会，导致该段登记（如费用申请权限点）永久缺失。
// 这里把遍历重复到系统版本不再前移为止：每轮最多推进一步，轮次上限取升级器段数以上。
// 各段 update 自身按幂等记录记账，重复执行是空转，不产生副作用。
@Component
public class UpgradeChainConvergence implements ApplicationListener<ContextRefreshedEvent> {

    // 版本段数量的安全上限：超过即视为已经收敛，避免版本被错误推进时死循环
    private static final int MAX_ROUNDS = 8;

    private final UpgradeExecutor upgradeExecutor;

    private final UpdateServie updateService;

    public UpgradeChainConvergence(UpgradeExecutor upgradeExecutor, UpdateServie updateService) {
        this.upgradeExecutor = upgradeExecutor;
        this.updateService = updateService;
    }

    @Override
    public void onApplicationEvent(ContextRefreshedEvent event) {
        String version = currentVersion();
        for (int round = 0; round < MAX_ROUNDS; round++) {
            upgradeExecutor.execute();
            String next = currentVersion();
            if (Objects.equals(version, next)) {
                return;
            }
            version = next;
        }
    }

    private String currentVersion() {
        return updateService.getSystemUpdateStatus().getCurVersion();
    }
}
