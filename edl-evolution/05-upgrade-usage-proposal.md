# upgrade 重构后的典型场景与使用方式提案

日期：2026-11-20。状态：**目标体验示例，尚未裁决、实现或编译验证。** 依据与问题编号见 [upgrade 专项评审](04-upgrade-review.md)。

本文回答“如果按推荐方向重构，使用者怎样写、怎样发布、失败后怎么办”。示例不修改当前 rmb-edl 模型，也不表示新的业务规则已确认。

## 1. 先区分现行能力和提案

| 内容 | 状态 |
|---|---|
| `upgrade Name from V_x to V_y`、`inject`、`update` | 现行 EDL 已有；目标版本保留主要书写形态 |
| upgrade 上的显式 `id` | **候选新增语法**，本文为讨论采用 `id "..."`，当前编译器不接受 |
| 迁移发布清单及下文 YAML 字段 | **候选发布契约**，不是现行 `edlconfig.json` 的有效配置 |
| 规划、执行、校验、状态查询 | **候选运行时能力**，不是已有 CLI 命令或生成 API |
| `CatalogMigrationV001` 等版本化 helper | **示例类型/接口**，当前工程没有这些实现 |
| 默认段级事务、锁、摘要检查 | **目标保证**，不能当作当前 runtime 已经具备 |

所有目标声明使用 `text` 代码块，避免被误当成现行可编译 EDL。以下的多个迁移构成同一条示例链；不是要求把示例原样写入项目。

## 2. 场景选择

| 想完成的事情 | 推荐入口 | 不推荐的做法 |
|---|---|---|
| 全新库建立必需的权限目录 | 首段版本迁移 | 给应用另加启动种子或循环补丁 |
| 已有库增加组织/费用申请目录 | 新增下一段迁移 | 修改已经执行过的旧 update |
| 跨多个版本部署 | 发布清单 + 自动规划完整路径 | 依赖 Spring 顺序，或要求多次重启 |
| 回填新增字段、恢复旧引用身份 | 新版本段 + 稳定迁移数据接口 | 任意调用随版本变化的当前业务流程 |
| 修复已经发布的数据问题 | 首期仍用新 ID、新版本段 | 删执行记录、改旧步骤、强制降低当前版本 |
| 每次启动保证目录与声明一致 | 单独、经业务确认的协调服务 | 不写 `to`，假装实现了 repeatable migration |
| 数据库结构变更 | DDL 工具配合多阶段发布 | 在 ORM 校验失败之后才尝试 EDL 回填 |
| 长时间扫描或外部系统补偿 | 独立运维任务；后续再评估断点能力 | 把启动阶段普通迁移当长任务平台 |

## 3. 场景 A：全新安装，不再编写启动补丁

### 使用者声明什么

以下示例仅展示权限目录/默认角色初始化的原有责任，不创建员工账号、不自动给账号授权。

**目标伪 EDL：**

```text
package rmb.migrations {
    upgrade InitAccessCatalog id "rmb.catalog.v001" from V_0_0 to V_0_1 {
        inject catalog : CatalogMigrationV001

        update registerAccessActions {
            catalog.registerAccessActions()
        }

        update createPermissionAdminRole {
            catalog.createPermissionAdminRole()
        }
    }
}
```

使用者只写迁移数据动作。检查是否执行过、开启事务、记账和推进版本由执行器负责；不会再在业务工程中编写 `UpgradeChainConvergence` 或直接调用 `doUpgrade()`。

`CatalogMigrationV001` 表示受版本约束的迁移 helper，不是对当前业务服务随意换个类名。它的代码/依赖冻结与摘要覆盖方式应在实施前确定；本文不声称只加版本后缀就自动实现历史可重放。

**目标发布清单示意（非当前配置）：**

```yaml
migrationSet: rmb
initialVersion: V_0_0
targetVersion: V_0_1
migrations:
  - rmb.catalog.v001
```

`migrationSet` 是迁移历史和锁的命名空间，不是自动推导的领域模块或限界上下文。首期只使用一个集合；清单应随发布制品携带，不能靠临时修改数据库版本伪造。

### 运行结果

1. 部署侧显式选择首次安装，并核验旧版迁移状态与相关业务数据，确认不是已有库或元数据丢失；只读预检据此规划初始路径，本身不创建记录。仅仅“查不到迁移状态”不足以判断全新库，无法确认时应拒绝并转入受控存量核验。
2. 执行模式取得集合锁，重新核验首次安装前提后，才初始化唯一状态并重查计划。
3. 两个 update 在一个段事务中执行；数据、记录和 `V_0_1` 一起提交。
4. 目标版本与历史一致，应用进入业务就绪状态。
5. 再次启动只校验，不再次创建角色或重复执行初始化。

首次安装并不自动绕过历史段。只有未来另行设计并验证的显式 baseline 才能跳过；当前提案不提供“空库直接写最新版本”捷径。

## 4. 场景 B：增加新功能，以及从旧版跨段升级

### 使用者只追加，不改旧段

**目标伪 EDL：**

```text
package rmb.migrations {
    upgrade AddOrganizationCatalog id "rmb.catalog.v002" from V_0_1 to V_0_2 {
        inject catalog : CatalogMigrationV002

        update registerOrganizationActions {
            catalog.registerOrganizationActions()
        }

        update createOrganizationAdminRole {
            catalog.createOrganizationAdminRole()
        }
    }

    upgrade AddDirectApplicationCatalog id "rmb.catalog.v003" from V_0_2 to V_0_3 {
        inject catalog : CatalogMigrationV003

        update registerDirectApplicationAction {
            catalog.registerDirectApplicationAction()
        }

        update createExpenseClaimantRole {
            catalog.createExpenseClaimantRole()
        }
    }
}
```

**相应目标发布清单示意：**

```yaml
migrationSet: rmb
initialVersion: V_0_0
targetVersion: V_0_3
migrations:
  - rmb.catalog.v001
  - rmb.catalog.v002
  - rmb.catalog.v003
```

清单列全本发布应包含的迁移描述，防止依赖或打包遗漏；展示顺序不参与调度。旧迁移的可校验描述必须保留，不能每次只带最新一个升级器。

### 三种部署得到同一个目标

| 数据库初态 | 待执行计划 | 历史处理 |
|---|---|---|
| 全新库 | v001 → v002 → v003 | 逐段形成记录 |
| 已提交到 `V_0_1` | v002 → v003 | 校验 v001，不重跑 |
| 已提交到 `V_0_3` | 无待执行迁移 | 校验全部必要历史 |

Bean 即使按 v003、v001、v002 注册，实际执行计划也不变；不需要重启三次。若清单声明 v003，但发布包未提供其描述，应在写业务数据前失败，而不是把 `V_0_2` 当作“已经收敛”。

旧二进制面对更新的数据库，也不自动倒退版本或默默启动；默认报告不兼容。滚动发布兼容窗口需要额外明确，本文没有承诺新旧应用任意混跑。

## 5. 场景 C：本段第二步失败，如何恢复

假设 v001 已提交，v002 的 `registerOrganizationActions` 完成后，`createOrganizationAdminRole` 抛出异常。

**目标运行结果示意：**

```text
migration: rmb.catalog.v002
failedStep: createOrganizationAdminRole
transaction: rolled-back
databaseVersion: V_0_1
applicationReady: false
```

- v002 的目录写入、步骤记录、完成记录和版本推进一起回滚。
- v001 保持已提交，不受影响。
- 排除失败原因后，重新执行从 v002 的第一步开始，随后执行 v003。
- 不能把 v002 第一步的临时成功日志当作已提交断点，也不能只重跑第二步。

使用者无需为普通数据库写入自己写“执行一次”的判断。仍需明确业务操作的前置条件；外部副作用、另开事务的 helper 不受段级数据库回滚保护，不能据此宣称安全自动重试。

若是迁移定义本身有 bug：已经在任何环境提交成功的 ID 不可改写；应设计新的修正迁移，并处理失败环境怎样到达可执行修正的状态。尚未形成任何持久历史的未发布草稿可以修改，但不能把“本库失败”当成“所有环境都没执行过”的证据。

## 6. 场景 D：一次性修复已发布的数据问题

首期推荐仍然使用版本迁移，而不是引入一个含义模糊的“无 to”脚本。假设经过调查，确需修复旧库中缺失的费用申请目录项；这里不扩大为自动授予用户权限。

**目标伪 EDL：**

```text
package rmb.migrations {
    upgrade RepairDirectCatalog id "rmb.catalog.repair.v004" from V_0_3 to V_0_4 {
        inject repair : CatalogRepairV004

        update restoreMissingAction {
            repair.restoreMissingDirectRegistrationAction()
        }
    }
}
```

发布清单目标改为 `V_0_4` 并追加该 ID。已有库执行修复；新库经过 v001–v003 后，如果目录已经符合修复目标，本段应安全无修改并记账。repair 的已确认作用域和前置检查必须明确，不借修复机制推断未知业务事实。

| 操作 | 目标行为 |
|---|---|
| 修改已经提交的 v003 内容 | 摘要不符，预检拒绝 |
| 改显示名或移动文件，稳定 ID 与语义未变 | 不视为新迁移 |
| 复制旧步骤、换一个新 ID但没有真实新需求 | 仍须评审；新 ID 不构成执行正当性 |
| 删除数据库执行记录来强制重跑 | 不提供普通业务入口，先调查历史一致性 |

独立于版本链的一次性修复属于后续候选能力：需要稳定 ID、适用版本条件、显式执行许可、同样的锁/事务/摘要协议。**首期示例不假造 `once`、`requires` 等已经可用的关键字。**

## 7. 场景 E：新增字段回填与历史 API 演进

这是通用演示，不是当前报销模型的新需求。假设一个示例系统要为历史记录补充来源标识。

**目标伪 EDL：**

```text
package demo.migrations {
    upgrade BackfillOrigin id "demo.origin.v002" from V_0_1 to V_0_2 {
        inject data : OriginBackfillV002

        update backfillOrigin {
            data.fillMissingOrigin()
        }

        update verifyOrigin {
            data.verifyNoMissingOrigin()
        }
    }
}
```

`OriginBackfillV002` 负责按已确认规则读取旧字段、补充新字段并检查结果。若第二步检查失败，整个回填段回滚；不会先推进版本后才发现缺数据。无法确定来源时应该拒绝并要求裁决，不能硬编码猜测。

推荐发布顺序：

1. 先用 DDL 工具增加兼容字段，旧字段暂时保留。
2. 部署能够同时理解旧/新表示的代码，完成 ORM 校验，再运行 EDL 回填。
3. 验证数据与消费者均已切换后，在后续发布执行收缩 DDL。

历史 helper 不应依赖一个将在下一版删除的普通业务 setter。选择保留版本化数据访问层，或另行设计经过验证的历史兼容策略；不能通过改写已发布迁移消除编译报错。大批量数据若无法接受单段事务时长，应改成独立运维任务或等待显式分批模式，而不是在 update 内偷偷逐条提交。

## 8. 场景 F：每次启动都协调目录，不是 upgrade

如果业务明确要求“每次启动检查并补齐某类声明式目录”，推荐由单独的协调服务执行幂等差异处理，不占用一次性迁移历史。

**目标操作流程示意：**

```text
校验或执行版本迁移
→ 运行已确认的目录协调规则
→ 校验业务启动前提
→ 开放业务
```

协调规则必须说明是否只新增、能否更新名称、是否允许删除/停用、管理员修改是否保留，以及与版本迁移的职责边界。同一个事实不要既由历史迁移又由协调服务互相覆盖。

rmb-edl 当前采用 upgrade 一次性登记权限目录，本次不改变这个选择；尤其不自动恢复管理员撤销的授权或给账号补特权。无需该行为时，不新增协调器。

## 9. 场景 G：预检、发布、双实例启动与故障诊断

以下是能力与结果的提案，不是可以直接复制执行的 CLI 命令。

| 使用者动作 | 目标结果 |
|---|---|
| 只读规划 | 输出当前/目标版本、待执行段、跳过原因、摘要差异及源码位置；不建状态记录、不执行步骤 |
| 执行已验证计划 | 获取锁后重读版本与历史，必要时重新规划；逐段事务提交 |
| 查询状态 | 区分已提交、待执行、历史冲突、版本不兼容和最近失败尝试 |
| 只校验启动 | 不执行迁移；还有待执行段时阻止业务就绪 |
| 查看失败 | 定位迁移 ID、步骤、源码、事务结果和关联日志，不只输出“升级失败” |

**只读规划输出示意：**

```text
migrationSet: rmb
currentVersion: V_0_1
targetVersion: V_0_3
history: valid
pending:
  rmb.catalog.v002  V_0_1 -> V_0_2
  rmb.catalog.v003  V_0_2 -> V_0_3
writesPerformed: false
```

两个实例同时启动时，实例 A 取得数据库迁移锁执行；实例 B 等待或按明确策略报告锁占用。B 取得锁后必须重读：如果 A 已完成，它只校验历史，不再按等待前的旧计划执行。锁超时、持有者退出和事务提交后的锁有效性需要数据库级测试，不能仅靠 Java `synchronized`。

生产可以选择单独的部署迁移进程，应用实例只校验；也可以在可靠锁协议下选择启动时迁移。两种方式共享同一个内核，不复制两套逻辑。执行期间业务请求、定时任务和其他新数据消费者必须受就绪门禁约束。

## 10. 对使用者的变化总结

| 现在 | 推荐目标 |
|---|---|
| 关心 Bean 顺序，必要时多轮遍历 | 关心版本关系与发布目标，执行器给出完整计划 |
| 依赖名称三元组去重 | 显式稳定 ID，发布后历史可校验 |
| 从生成代码猜事务边界 | 一段一个事务，失败恢复规则明确 |
| 修改旧块后期待它重跑 | 新增修正迁移，旧内容变化明确报错 |
| 不写 `to` 混用追加脚本/初始化 | 版本迁移、一次性修复、持续协调分开表达 |
| 只能看启动日志猜是否完成 | 可预检、可定位差异，以目标和历史判定就绪 |

推荐先裁决 [专项评审的待决项](04-upgrade-review.md#8-待裁决项)，再把目标声明转换成正式语法、生成契约和真实端到端测试。本文不代表上述新用法已经可用。
