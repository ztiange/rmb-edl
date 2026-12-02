# REV-AC-10 · 管理员是管理侧全权账号，生产同样首启引导

- 记录日期、确认日期：2026-12-02。
- 确认依据：用户复核联调环境时提出「开发环境种子 E1001/E1002 仅用于联调、生产环境不播种，这个很奇怪；我希望 E1001/E1002/admin 都与生产环境的用户同样管理；现在 admin 几乎没有任何权限」。经核对后追问确认：**管理员没有员工身份，只能做管理相关的事情**。

## 问题

1. `DevSeed` 带 `@Profile("!prod")`，是唯一创建 `admin` 账号并绑定管理员角色的地方。生产全新库因此没有任何账号：谁都不能登录，也就没人能赋权——**自举死锁**。
2. 这与 [Q1 已裁决](../../../design/app-rollout-plan.md) 的「受控首启引导；目录与角色由 EDL `upgrade` 初始化，账号→角色绑定由应用层幂等执行」只对齐了一半：目录与角色确实由 upgrade 建，**账号→角色绑定却被锁在开发种子里**。
3. admin 看上去「没有任何权限」，是因为它没有员工流程身份，登录后业务菜单为空、助手通道直接返回 `EMPLOYEE_IDENTITY_REQUIRED`。这是 [REV-AC-03](2026-11-15-local-account-provisioning.md) 与 Q10「admin 保持纯管理账号」的既定结果，不是缺陷；缺陷是它只存在于开发环境。

## 确认结论

1. **管理员是管理侧全权账号**：持有管理侧全部权限点——`accessctl:configure`、`accessctl:manageAccount`、`accessctl:bindIdentity`、`organization:manageEmployee`、`duty:configureDuty`。三者的并集即「超级管理员」的全部能力，不另设聚合角色（避免与三个能力角色的授权漂移）。
2. **管理员不持业务权限点、不绑员工流程身份**：不能申请、填报、审批、办理资金或发起结清。审批与经办必须落在具体员工身上，管理员不在「财务审批」「出纳」职责的解析范围内。业务端点与助手通道对其返回 `EMPLOYEE_IDENTITY_REQUIRED` 是正确结果，不是待修的故障。
3. **首启引导开发与生产同一段代码**：`AdminBootstrap` 不受 profile 限制，只在页面通道执行（`app.channel=web`），幂等——账号存在则只补角色，不重置密码。
4. **生产凭据受控**：`RMB_ADMIN_INITIAL_PASSWORD`（或 `app.admin.initial-password`）提供初始密码；生产未提供时**拒绝启动**并给出指引，不以「随机生成 + 打印到日志」代替。登录后须立即改密并从环境中移除。非 prod 仍随机生成并只打印一次。
5. **E1001/E1002 仍是开发夹具**（Q4）：只在非 prod 播种员工档案与外部系统桩。它们的角色与职责走的是与页面端点相同的应用层操作（`ensureXxxRole` + `assignRole`、`dutyDAO.assign`、`employeeService.createEmployee`），不存在第二套赋权实现。
6. 开发种子保留了「重置为约定密码并补做首改」这一便利，**仅限非 prod**；生产账号必须完成首登改密，两者行为不同，属已知差异。

## 替代与影响

- 细化 [REV-AC-03](2026-11-15-local-account-provisioning.md) 与 [Q10](../../../design/app-rollout-plan.md) 中「admin 保持纯管理账号」的落地方式：账号建立归首启引导、不再归开发种子；管理侧权限表述明确为上述 5 项，业务侧明确排除。
- 落点：`app/core/src/main/java/rmb/app/bootstrap/AdminBootstrap.java`（新增）、`DevSeed.java`（移除 admin 相关职责）、`README.md`（首启引导说明）。
- 未改变 [UC-12-01](../../spec/modules/module-12-access-control/use-cases/UC-12-01-角色与权限配置.md) 的权限点目录只读口径，也未引入任何「按账号名放行」的隐式特权：管理员的能力全部来自显式角色与显式授权，可在「角色与授权」界面看到与改动。
- 仍待决：生产环境管理员密码的轮换与保管方式（是否接入密钥管理）、是否需要「运维只读」这类介于管理与业务之间的账号。
