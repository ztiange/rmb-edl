package rmb.app.bootstrap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.accessctl.PasswordPolicy;

/**
 * 首个管理员的受控首启引导内容（Q1 裁决、REV-AC-10）：目录与角色由 EDL {@code upgrade} 建立，
 * 账号与「账号→角色」绑定由本类幂等执行。开发与生产走同一段代码，生产不再是「不播种」的空白。
 *
 * <p>admin 的定位（REV-AC-10）：只做管理侧的事——访问控制、员工档案、流程职责；
 * <b>不持业务权限点、不绑员工流程身份</b>。因此它在业务端点与助手通道会被拒
 * （{@code EMPLOYEE_IDENTITY_REQUIRED}），这是设计而非故障：审批与经办必须落在具体员工身上。
 *
 * <p>凭据来源：
 * <ul>
 *   <li>{@code app.admin.initial-password}（环境变量 {@code RMB_ADMIN_INITIAL_PASSWORD}）有值时直接使用；</li>
 *   <li>未提供且未要求（开发）：随机生成并只打印一次，便于本地联调；</li>
 *   <li>未提供且 {@code app.admin.require-initial-password=true}（生产）：<b>拒绝启动</b>并给出指引——
 *       宁可起不来，也不留一个谁都登不进、也没有明文密码的库。</li>
 * </ul>
 * 账号已存在时整段跳过：重启不重置密码、不重复绑定。
 *
 * <p>「做什么」与「何时跑」分开：本类只承载前者，由 {@link AdminBootstrap} 在页面通道启动时触发。
 */
@Component
public class AdminProvisioner {

    private static final Logger log = LoggerFactory.getLogger(AdminProvisioner.class);

    static final String ADMIN_ACCOUNT_ID = "admin";

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private AccessCatalogService catalogService;

    @Value("${app.admin.initial-password:}")
    private String initialPassword;

    // 是否要求显式提供初始密码：生产为 true（application-prod.properties），开发为 false。
    // 用配置项而不是 profile 嗅探——口径写在配置里，测试不必伪造 profile 去触发。
    @Value("${app.admin.require-initial-password:false}")
    private boolean requireInitialPassword;

    // 幂等入口：账号不存在才建档，任何情况下都补齐管理侧角色
    @Transactional
    public void ensureAdminAccount() {
        if (accountDAO.findByAccountId(ADMIN_ACCOUNT_ID) != null) {
            // 账号已存在就不碰密码，只补管理员角色（缺角色时补授，等价于权限管理员手工分配）
            bindManagementRoles();
            return;
        }
        String password = resolveInitialPassword();
        Account account = accountDAO.create(ADMIN_ACCOUNT_ID);
        account.resetToTemporaryPassword(password);
        bindManagementRoles();
        log.info("首启引导：已创建管理员账号 {}，首次登录必须修改密码", ADMIN_ACCOUNT_ID);
    }

    // 管理侧三个角色的并集即「全部管理权限点」：访问控制 3 项 + 员工档案 1 项 + 流程职责 1 项。
    // 不含任何业务权限点，也不绑定员工流程身份（REV-AC-10）。
    private void bindManagementRoles() {
        if (Boolean.TRUE.equals(catalogService.bootstrapAdmin(ADMIN_ACCOUNT_ID))) {
            log.info("首启引导：{} 已绑定权限管理员角色", ADMIN_ACCOUNT_ID);
        }
        if (Boolean.TRUE.equals(catalogService.bootstrapOrganizationAdmin(ADMIN_ACCOUNT_ID))) {
            log.info("首启引导：{} 已绑定组织管理员角色", ADMIN_ACCOUNT_ID);
        }
        if (Boolean.TRUE.equals(catalogService.bootstrapDutyAdmin(ADMIN_ACCOUNT_ID))) {
            log.info("首启引导：{} 已绑定流程职责管理员角色", ADMIN_ACCOUNT_ID);
        }
    }

    // 密码只在这一处决定来源；生产没有可用密码就直接失败，不用「随机生成 + 打印」敷衍过去
    private String resolveInitialPassword() {
        if (initialPassword != null && !initialPassword.isBlank()) {
            String value = initialPassword.trim();
            if (!PasswordPolicy.isStrong(value)) {
                throw new IllegalStateException(
                        "app.admin.initial-password / RMB_ADMIN_INITIAL_PASSWORD 不满足密码强度"
                                + "（8-64 位，须同时包含字母和数字）");
            }
            return value;
        }
        if (requireInitialPassword) {
            throw new IllegalStateException(
                    "生产环境缺少首个管理员密码：请设置 RMB_ADMIN_INITIAL_PASSWORD 后重启；"
                            + "该密码只在首次创建账号时使用，登录后应立即修改并从环境中移除");
        }
        String generated = PasswordPolicy.randomInitialPassword();
        log.warn("首启引导：admin 初始密码（仅本次打印，登录后须修改）：{}", generated);
        return generated;
    }
}
