# RMB EDL 项目

这是一个独立的人民币领域 EDL 工程，包含基础金额值对象、账户实体、组织员工和访问控制（用户 + RBAC）模型。

## 目录

- `spec/`：业务用例需求；具体用例位于 `spec/modules/module-*/use-cases/`
- `doc/`：业务理解与已确认决策
- `design/uml/`：UML 领域模型源码、渲染图与设计说明
- `src/model/`：EDL 模型源文件
- `src/test/model/`：EDL 模型单元测试
- `src/test/acceptance/`：针对用例的验收测试约定目录
- `src/model/shared.edl`：共享值对象 `Money` 与退款方式 `RefundMethod`
- `src/model/accessctl.edl`：访问控制模型——用户账号、角色、资源、动作、权限与授权服务
- `src/model/organization.edl`：组织与员工（`Employee`）及其 DAO
- `src/model/integration.edl`：员工生命周期与登录账号的联动监听器；`EmployeeRef` 的来源绑定
- `src/model/expense-account.edl`：费用账户 BC（账户／交易／流水／资金来源坐标）
- `src/test/model/RbacQueryTest.edl`：RBAC 查询与授权行为测试
- `src/test/model/UserModuleTest.edl`：用户注册、密码生命周期与 RBAC 对接测试
- `src/test/model/EmployeeReactorTest.edl`：员工 → 账号联动测试
- `src/test/model/ExpenseAccountTest.edl`：费用账户记账、余额派生、关账与查询测试
- `PORTING-expense-account.md`：`expense-account.ddd` → EDL 的映射与语言缺口说明
- `DESIGN-employee-loan-account.md`：参考 `test/` 账户模型的员工借款账户设计方案（草案）
- `edlconfig.json`：EDL 持久化配置
- `pom.xml`：生成 Java 代码的运行时依赖与编译配置
- `build.sh`：生成 EDL Java 源码并编译

## 构建

需要 JDK 21、Maven 3.9+，以及一份 EDL 编译器 jar（`edl-compiler.jar`，兼作语言服务的那个包）。
在仓库里时先在仓库根目录运行一次 `./build.sh`；单独使用本工程时，装好 EDL VS Code 扩展即可，
扩展包里自带编译器。然后在本目录运行：

```bash
./build.sh
```

脚本按以下顺序找编译器，找第一个存在的：

1. 环境变量 `COMPILER` 指定的路径；
2. 工程内的 `tools/edl-compiler.jar`——把 jar 放进这里可以锁定版本，适合 CI 或独立分发；
3. 上层仓库的 `lang-edl/cli/target/edl-compiler.jar`（本工程还在仓库里时用本地最新构建）；
4. 已安装的 EDL VS Code 扩展里的 `/resources/edl-compiler.jar`（取版本号最大的扩展）。

生成的 Java 源码位于 `target/edl-gen/`，EDL 测试源码位于 `target/test-edl-gen/`。
构建脚本会生成主模型和测试源码、编译并运行测试；修改模型或测试后重新运行即可。

> 用扩展内置的编译器时要注意版本漂移：内置的是扩展安装那一刻的快照。工程要长期复现构建，
> 建议把对应版本的 jar 放进 `tools/`（或在 CI 里显式设置 `COMPILER`）。

## 访问控制模型

访问控制模型全部位于 `rmb.domain.accessctl` 包（`src/model/accessctl.edl`）。
用户账号与 RBAC 主体合并在同一个包内，`User` 不单独拆包，因此不再有跨包循环引用。

角色与权限：

- `User` 直接作为 RBAC 主体；`UserRole` 把角色分配给 `User`，用户查询与授权判定都使用 `User.userId`。
- `Resource` 包含多个 `Action`（例如 `create`、`disable`）；每个 `Action` 从属于一个资源。
- `Role`、`Resource`、`Action` 是可配置的实体，支持启用/停用。`RolePermission` 将一个动作授权给角色，
  并可独立启用/停用该角色的授权；`UserRole` 将角色分配给用户。
- `Role` 和 `Resource` 使用 `domain-behavior Status` 描述启用/停用及状态迁移；Resource 的行为还负责 Action 的创建、读取、更新、删除。删除 Action 时同步清理关联授权。
- `RbacService` 提供目录查找与创建、角色分配/撤销、权限授予/撤销，以及 `isAllowed`
  访问判定。访问判定会拒绝已停用的用户、角色、资源、动作或权限。

`RbacService` 还提供按用户查询角色、按角色查询能力的接口。`RbacQueryTest` 覆盖这两类查询
（含跨用户数据隔离），并验证撤销角色后访问判定变为拒绝。

用户账号：

- `User` 保存只读必填的 `userId`、`displayName`、`passwd` 和只读 `enabled`。
- `User` 使用 `domain-behavior Status` 描述密码与启用状态：新注册用户初始为 `passwordChangeRequired`（密码待修改），
  `changePasswd` 后进入 `active`；管理员 `resetPassword` 后回到 `passwordChangeRequired`；
  `deactivate`/`activate` 在 `active` 与 `inactive` 之间迁移，并同步 `enabled`。
- `UserService` 提供注册、按 `userId` 查询、修改密码、重置密码、启用/停用，并把角色分配、撤销和权限判断委托给 `RbacService`。
  仅 `active` 用户可被停用；待改密用户保持 `passwordChangeRequired`。访问判定以 `User.enabled` 为准。
- 注册时会拒绝已存在的 `userId`，并校验初始密码非空。
- `passwd` 目前是示例字段；生产环境应存储哈希值，或把密码交给外部认证系统，避免持久化明文密码。

`UserModuleTest` 覆盖用户注册、密码状态迁移，以及停用后拒绝访问、重新启用后恢复访问和撤销角色。

业务服务应在执行受保护操作前调用 `isAllowed`。当前模型未声明数据库唯一约束；
生产环境应对用户 `userId`、角色/资源/动作 `code` 以及权限关联组合建立唯一约束，
以防并发写入产生重复记录。角色继承、租户隔离和数据范围授权不在此基础框架内。

## 在 VS Code 里编辑

本工程可以单独用 VS Code 打开（工作区根目录就是本目录）。装了 EDL 扩展后，打开任一 `.edl`
文件即可获得语法高亮、大纲、跳转定义、补全与编译诊断：

- 扩展包里自带编译器 jar；如果本工程仍位于编译器仓库内，扩展还会优先用仓库里
  `lang-edl/cli/target/edl-compiler.jar` 的最新构建。
- JVM 类型来自 `target/gen-cp.txt`（`./build.sh` 生成），没有它时模型里引用的 Java 类型会解析失败，
  表现为大量 “undefined for the type …” 诊断；先构建一次即可。
- `edlconfig.json` 需要留在工程根目录，编译器靠它决定持久化 API 等生成选项。
