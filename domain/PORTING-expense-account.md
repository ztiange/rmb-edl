# expense-account.ddd → EDL 移植说明

## 1. 结论

已把 `rmb/model/expense-account.ddd` 的费用账户模型移植到本工程的
`rmb.domain.expenseaccount` 包，并补了一个真实创建/记账/关账/查询的 `test-case`。

- `./build.sh`：EDL 生成、javac、全部 16 个测试通过（其中费用账户 3 个）。
- 主体结构（账户 → 交易 → 流水、余额派生、状态机、两个查询、三个 lookup）可以表达。
- 有 6 类内容**当前 EDL 语义无法等价表达**，只能近似或移到实现侧，见 §4。

## 2. 变更清单

| 文件 | 变更 |
|---|---|
| `src/model/expense-account.edl` | 原 stub 替换为费用账户 BC 的完整移植 |
| `src/model/shared.edl` | 增加 `RefundMethod` 枚举（对应 `.ddd` shared kernel） |
| `src/model/integration.edl` | 用 `EmployeeRef` 的空绑定替换原 `ApplicantRef` stub 绑定 |
| `src/test/model/ExpenseAccountTest.edl` | 记账、余额、关账、非法入账、查询的运行时测试 |
| `src/test/resources/HibernateApplicationContext-test.xml` | 扫描 `rmb.domain.expenseaccount` / `...impl` |
| `README.md` | 目录索引补充新文件 |

## 3. 映射对照

| `.ddd` | EDL 落点 | 状态 |
|---|---|---|
| `context ExpenseAccountContext` | `package rmb.domain.expenseaccount` | 近似：package 不是 BC 边界 |
| `aggregate ReimbursementAccount` | `entity ReimbursementAccount` | 近似：无 aggregate 构造 |
| 嵌套 `entity AccountTransaction/AccountEntry` | 顶层 `entity` + `part` / 单值 `part` | 近似：丢失嵌套作用域 |
| `value-type FundSourceCoordinate/FundFact` | `datatype` | ✅ |
| `value-type TransactionDetail`（四选一联合） | 展平 `datatype`：`type + 各分支可空字段` | ✗ 无法表达联合 |
| `enum EntryDirection` / `RefundMethod` | `enum` | ✅ |
| `ref Employee {}` | `ref-contract EmployeeRef {}`（空快照，纯身份） | ✅ 编译通过；空绑定 `EmployeeRefFromEmployee` 已生成（测试里用 `setId/setSource` 构造，未走 `ref-build`） |
| `ref AuthorizationOrder { owner: Employee }` | `ref-contract AuthorizationOrderRef { ownerId, ownerSource }` | ✗ 契约不能内嵌身份，只能展平 |
| `readonly authorization/quota` | `readonly required` | ✅（`required` 是构造参数，不是校验） |
| `transactions: AccountTransaction[]` | `part transactions : ...[*] opposite account` | ✅ |
| `AccountTransaction.entries[]` + `transactionHasSingleEntry` | 单值 `part entry : AccountEntry` | 近似：把“恰好一条”变成结构约束，但 entry 可被替换/独立创建 |
| `derived totalInflow/totalOutflow/balance` | 实体 `op`，每次重算 | 近似：不是可查询的 derived 属性 |
| `lookup findByAuthorization` | `entity-dao` op + HQL/Xbase 过滤 | 近似：`ensure` 丢失 |
| `lookup findOpenByEmployee/findUnsettledByEmployee` | `entity-dao` op + Xbase 过滤 | 近似：`identity-of` 用空契约参数代替 |
| `query findFundFactsBySettlement/findFundFactBySource` | 实体 `op` | ✅（查询逻辑在 Xbase，不是声明式 HQL） |
| `invariant ...` | `Assert`（命令/DAO 内）或结构约束 | 部分：见 §4.2 |
| `property transactionsAreAppendOnly` | 无对应构造 | ✗ |
| `behavior lifecycle` | `domain-behavior Lifecycle` | ✅ 状态/迁移 |
| `final closed(closedAt)` | `state closed` + `readonly closedAt` 字段 | 近似：无 final、无状态载荷 |
| `event TransactionPosted/AccountClosed` | 实体级 `signal` + 手工 `eventManager.fire...` | 近似：无 `emit`，不随命令自动声明 |
| `require` / `desc` | `Assert` / 注释或省略 | 近似：丢失契约名与可机检性 |
| `Money` / `Currency` code-set | `datatype Money` / `String currency` | 近似：无 code-set |

## 4. EDL 当前无法表达 / 只能近似的点

### 4.1 结构与类型

1. **没有鉴别联合（sum type）**
   `TransactionDetail = disbursement | settlement | refund | reimbursement` 每个分支字段不同。
   EDL 只能写成 `type : String` + `loanOrderId` + `settlementId` + `method` 全部可空。
   后果：非法组合可表示（如 `type='settlement'` 却带 `loanOrderId`），没有穷尽性检查；
   需要在 `directionFor`、`findFundFactsBySettlement` 和命令 `Assert` 里补校验。
2. **没有嵌套类型**
   `AccountTransaction` / `AccountEntry` 在 `.ddd` 里是 aggregate 内的嵌套 entity；
   EDL 只能提升为顶层 entity 再用 `part`。后果：嵌套作用域、成员可见性、只能经宿主创建
   这些约束消失；`AccountEntry` 可被独立 `create`，也可能出现无主 entry。
3. **没有 aggregate / BC 边界**
   package 只是名字空间，不提供聚合根、BC 边界或跨边界引用检查（原 `context` 语义）。
4. **没有 `code-set`**
   `Currency` 在 `.ddd` 是跨 BC 共享的开放码表；EDL 只能 `String`（本工程的 `Money.currency`
   已经是 `String`），无法表达“单一权威 + 值域可配置”。

### 4.2 不变量与契约

EDL 没有 `invariant` / `property` / `ensure` / `require` / `desc`。只有实体/服务里的 Xbase
`Assert`，而且 `Assert` 只在被调用时执行。

| `.ddd` 约束 | 移植处理 | 是否等价 |
|---|---|---|
| `quotaNonNegative` | `DAO.^create` 里 `Assert` | 仅创建入口；直接 `create` 仍可绕过 |
| `closedRequiresZeroBalance` | `close` 里 `Assert` | ✅ 命令门禁 |
| `entryAmountPositive` | `postTransaction` 里 `Assert` | ✅ 命令门禁 |
| `entriesMatchCurrency` | `postTransaction` 里 `Assert` | ✅ 命令门禁 |
| `entryDirectionMatchesTransactionType` | `directionFor(detail)` 决定方向 | ✅ 结构上由构造保证 |
| `transactionHasSingleEntry` | 单值 `part entry` | ✅ 结构上保证，但 entry 可替换 |
| `fundTransactionsHaveSource` | `postTransaction` 里 `Assert` 字段完整性 | ✅ 命令门禁 |
| `authorizationIsUnique` | `DAO.^create` 查重 | 仅应用层；无数据库唯一约束，存在并发窗口 |
| `fundSourceIsUnique` | 未实现 | ✗：需要唯一索引或“先查后写”的编排 |
| `transactionsAreAppendOnly` | 未实现 | ✗：`part` 自动生成 `removeFromTransactions`，`entry` 有 setter |

`derived` 的“空集为该币种零值”在 `op` 里实现；但 `derived` 不能出现在 HQL/`select` 中，
调用方只能走 Java 方法。`lookup` 的 `ensure` 也没有执行点。

### 4.3 状态机与事件

1. **状态没有参数，也没有 `final`**
   `final closed(closedAt)` 只能退化为 `state closed` + `readonly closedAt` 字段。
   好处是字段没有 public setter；坏处是“final”和“状态载荷”都不是类型系统的一部分。
2. **没有 `event` 声明 / `emit`**
   状态机 `input` 会自动产生 `BeforeXxx`/`Xxx` 事件，但不能声明
   `TransactionPosted(detail, occurredAt, postedAt, fundSource)` 这种领域事件。
   移植用实体级 `signal` + 手工 `eventManager.fire...`：
   - 事件不是命令的自动结果，调用方/命令体决定何时发；
   - 与状态迁移的相对顺序要手写；
   - `signal` 与 `.ddd` 的 `event` 语义不同（前者是监听器钩子，后者是业务事实）。
3. **没有 `reactor`**
   原 `.ddd` 的 `postTransaction` 只 `emit`，交易/流水的追加由外围 reactor 完成。
   本移植在命令体内直接 `createAndAddtoTransactions(...)` + 创建 entry。
   这符合“EDL 没有 reactor”的现实，但把编排责任移进了聚合命令。

### 4.4 引用

1. **ref-contract 不能内嵌 ref-contract / identity 成员**
   `AuthorizationOrder { owner: Employee }` 的 `owner` 是契约内的身份成员。
   EDL 契约字段只允许基础类型/枚举/datatype，`owner` 只能展平成 `ownerId + ownerSource`。
   后果：丢失“owner 属于 AuthorizationOrder 契约”的成员地址语义；查询路径从
   `authorization.owner.id/source` 变成 `authorization.ownerId/ownerSource`。
2. **契约身份的 `source` 在 HQL 里不可解析**
   实测 `where a.authorization.source = {source}` 报 `source cannot be resolved`；
   `a.authorization.id` 可以（`id` 是 HQL 特殊引用）。移植改为“HQL 按 id 取候选，Xbase 再比 source”。
   这是 ref 身份列在查询侧的一个实际缺口。
3. **身份契约的构造方式很窄**
   没有来源绑定（例如 `AuthorizationOrderRef` 的 BC 还没移植）时：
   - `AuthorizationOrderRef::of(...)` 解析失败：`of` 是 HQL 关键字（`member of`），生成的
     静态工厂在 EDL 里不可调用；
   - `it.id := ...` 也失败（`id` 是 HQL 特殊 token），只能用 `setId`/`setSource`。
   本移植在测试里用 `new` + `setId/setSource` 绕过。有绑定时应优先 `ref-build`。
4. **`identity-of Employee` 没有专门类型**
   用空快照 `ref-contract EmployeeRef {}` 承载 `(id, source)`，这是可行的近似；
   但 `EmployeeRef` 与 `AuthorizationOrderRef.owner` 之间没有类型联系（后者是坐标列）。

### 4.5 值对象与可空性

1. **datatype 不是不可变值对象**
   EDL `datatype` 有 setter、没有自动 `equals/hashCode`；`Money`、`TransactionDetail`、
   `FundFact` 都可以在构造后被改写。`.ddd` 的 `value-type` 语义（不可变、按值比较）无法直接表达。
2. **没有 `?` 可选标记**
   `fundSource?` 在 EDL 里只能写成普通可空字段。更麻烦的是嵌入 datatype 字段会被自动
   初始化为 `Type.create()`（生成代码是 `= FundSourceCoordinate.create()`），所以
   “字段为 null”不等于“没有值”。移植里改为判断 `instructionId`/`confirmationId` 是否为空，
   并在 `settlement` 时显式把 `fundSource` 置 null。
3. **`readonly` 只约束 setter**
   `readonly` 不阻止同实现类内赋值，也不是数据库不可变约束；本移植用它把
   `closedAt` 的 public setter 去掉，但状态机实现类仍可直接写字段。

### 4.6 账本性质

- **append-only** 无法声明。`part` 自动生成 `removeFromTransactions` / `removeAllTransactions`，
  单值 `part entry` 生成 `setEntry`；这些都能改历史。只能在 service/入口层约定，或等语言支持
  `property`/只追加集合。
- **唯一约束**（同一授权单据一个账户、同一资金来源坐标一笔交易）没有声明式表达。
  `entity-dao` 查重能挡住常规路径，但并发下需要数据库唯一索引兜底。
- **金额精度**：`BigDecimal` 可用；`Money` 的币种仍是 `String`，没有 `Currency` 值域约束。

## 5. 在 EDL 里补上的约束（有运行时证据）

`ExpenseAccountTest` 覆盖：

- 账户 `open` 出生、`postTransaction` 追加交易 + 单条流水；
- `totalInflow` / `totalOutflow` / `balance` 的派生值；
- `findByAuthorization`（HQL id + Xbase source 过滤）、`findOpenByEmployee`、
  `findUnsettledByEmployee`；
- `findFundFactBySource` / `findFundFactsBySettlement`；
- 平账后 `close`，`closedAt` 定格，`closed` 后拒绝再记账；
- 重复授权单据、零金额、币种不符被拒绝。

未覆盖：`fundSourceIsUnique`、append-only、并发唯一性（见 §4.2/§4.6）。

## 6. 构建证据

```bash
cd /Users/zhangtiange/Projects/lang-edl-v5/rmb
./build.sh
```

最近一次结果：`Tests run: 16, Failures: 0, Errors: 0, Skipped: 0`，`BUILD SUCCESS`；
费用账户测试为 `ExpenseAccountTest` 的 3 个 `test-op`。
生成物在 `target/edl-gen`（不入库）。

## 7. 如果要进一步收敛缺口

优先级从高到低：

1. **联合类型**：`TransactionDetail` 是当前最大的表达缺口；若语言增加 discriminated union
   （或允许 datatype 继承/变体），可去掉所有“type + 可空分支字段”的运行时校验。
2. **声明式不变量/属性**：`invariant`、`property ... on command`、`ensure`、`require` 能直接
   消灭 §4.2 的大部分 `Assert` 与 §4.6 的 append-only 缺口。
3. **状态载荷 + final**：`final closed(closedAt)` 与事件声明/`emit`，可让状态机成为业务事实的
   唯一来源，而不是“状态 + 手工字段 + 手工 fire”。
4. **ref 成员与查询**：允许 ref-contract 内嵌 identity 成员，并让 `source` 可进 HQL；
   修复 `of` / `id` 的关键字冲突（或提供 `ref-identity` 构造表达式）。
5. **嵌套 entity / 只追加集合 / 唯一约束**：分别对应 §4.1、§4.6 的账本性质。
