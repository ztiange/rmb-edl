# 员工借款账户模型设计方案

> 状态：**草案，尚未落 `.edl`、未编译**。本文只回答“怎么设计、为什么这样设计、哪些地方不能照搬”。
> 参考模型：`/Users/zhangtiange/Projects/edl/test/src/model/account/*.edl`、`.../transaction/*.edl`（lovelystove 库存/额度账户）。
> 目标工程：`rmb`（`rmb.domain`，已有 `Money`、`Employee`、`RBAC`、费用账户 stub）。

---

## 1. 结论

可以，而且适合直接借用结构。`edl/test` 的账户模型不是某一个实体，而是一套**五件套**：

1. 账户基类（余额 + 流水集合 + 记账/关账原语）；
2. 具体账户（按户/按年/按区域，额度与校验）；
3. 流水（带 `thisBalance` 余额快照，只增不改）；
4. 业务单据（状态机驱动，放款/撤销/冲正）；
5. 汇总账户 + 联动监听器（额度占用、超额告警）。

员工借款同样需要“额度—占用—回收—冲正—汇总”，可以一一对应。但有 **6 处语义差异**必须改，不能照抄（见 §3.3），其中最重要的是：

- 库存模型里系统账户记 `−amount`（剩余库存减少）；借款里公司侧记的是**应收**，与员工账户**同号**累加，预算余额靠 `budget − outstanding` 派生；
- 参考模型是“一户一年一账户”；借款建议“**一员工一账户**”，年度只作为政策/报表维度；
- `test` 工程有 `LSRegion → LSVillage → LSFamily` 层级，`rmb` 只有扁平的 `Employee`，**部门级汇总账户暂时无处挂**（可先用公司级资金池 + 字符串成本中心统计替代）。

复用度估计：结构 ~90%，语义改写 ~40 行，新增校验/测试为主。

---

## 2. 参考模型解剖

### 2.1 五件套与职责

| 构件 | 位置 | 职责 | 关键写法 |
|---|---|---|---|
| `LSCoalAccount` 账户基类 | `account/LSCoalAccountFlow.edl:11` | 持有 `amount`、`part _flows`、`getFlows()`、抽象 `createFlow` / `close` | `part _flows : LSCoalAccountFlow[*] opposite account`；`getFlows()` 用 `#[from ... where account = {this}]` 重查 |
| `LSFamilyCoalAccount` 户账户 | `account/LSFamilyCoalAccount.edl:12` | 继承基类，加 `year` / `family`，`checkValid()` 读系统限额 | `Assert(!gt(amount, coalMaxLevel), ...)`；状态机 `created/closed` + `input createFlow` / `input close` |
| `LSCoalAccountFlow` 流水 | `account/LSCoalAccountFlow.edl:22` | 记账原子操作 + 余额快照 | `belongs to account`；`op $commit()` 里 `account.amount += amount`、`thisBalance := account.amount`、`Assert(>=0)`、`account.checkValid` |
| `LSSystemAccount` / `LSSystemCoalAccount` | `account/LSSystemAccount.edl:12`、`LSSystemCoalAccount.edl` | 年度系统账户 + 库存阈值；`locked` 状态 + `stockwarning` 信号 | `start()` 里 `create` 子账户；`service` 取“唯一未关闭”账户；`refreshTo(newYear)` 关旧开新 |
| `LSRegionCoalSummaryAccount` 汇总账户 | `account/LSRegionCoalSummaryAccount.edl:64` | 区域 `limitation` + `amount`（额度占用）；超限建告警任务 | `input submit(amount)` 先加后判，超额时 `newTransactionExecutor` 里建任务，再 `Assert` 回滚 |
| `LSCoalReserveTransaction` 单据 | `transaction/LSCoalReserveTransaction.edl:48` | 生命周期 `created → processing → invoiceSubmitted → finished/canceled` | `input commit()` 里同时给户账户与系统账户记流水，再 `next state` |
| `LSCancelCoalReserveTransaction` 冲正单 | `transaction/LSCancelCoalReserveTransaction.edl:14` | 独立单据，反向记账 | `op commit()` 里两条反向 `createFlow`，不修改原流水 |
| 联动监听器 | `account/LSRegionCoalSummaryAccount.edl:14,28` | 区域创建时初始化汇总账户；单据 `commit`/`cancel` 驱动汇总账户 | `entity-events-listener X for Y { on entityStarted(){} on commit(){} }` |

### 2.2 值得照搬的 5 个手法

1. **账户金额只有一个写入点**：所有变更都过流水实体的 `$commit()`，而不是散落在单据里。单据只负责“创建流水”。
2. **流水带余额快照**：`thisBalance` 记账后定格，对账时不必重放；流水只增不改。
3. **冲正用反向单据**：取消不删流水，`LSCancelCoalReserveTransaction` 反向补一条，审计链完整。
4. **额度校验放在账户**：`checkValid()` 在账户侧实现，流水 `$commit` 末尾调用，单据不重复写规则。
5. **汇总账户只做“占用”不做“余额”**：`limitation/amount` 与真实账本解耦，超限另走告警（任务）。

### 2.3 参考模型自身的缺口（设计时一并规避）

- 没有并发控制：两个请求同时 `$commit` 会丢更新（`build.sh` 单线程测试看不出来）。借款涉及钱，记账入口需要事务/乐观锁（实现侧，或后续验证 `lock op`）。
- 没有唯一约束：`LSSystemAccountService.getAccount()` 假设“只有一个未关闭账户”，靠约定不靠约束。
- `$commit` 先改后 `Assert`：依赖事务回滚；如果调用方没包事务，会留下脏余额。借款模型改为**先校验后写入**，或在同一个 `op` 内完成。
- `checkValid` 读的是“当前系统账户”的全局参数，历史单据无法解释当时的限额；借款把额度**快照在员工账户上**。

---

## 3. 员工借款的领域映射

### 3.1 业务闭环

```
开户(员工入职) → 借款申请 → 审批 → 放款(记账) → 报销冲抵 / 现金还款 / 工资扣回
      ↑                                    ↓
   额度调整                          结清 → 销户
      └──────── 冻结(离职/逾期) ←──────────┘
```

核心口径：

- **未清本金**（`outstanding`）= Σ 放款 − Σ 还款 − Σ 冲抵 ± 冲正；
- **可用额度** = `creditLimit − outstanding`；
- 一笔放款 = 员工账户 +X、公司资金池 +X（应收增加、预算余额减少）；
- 一笔还款 = 员工账户 −X、公司资金池 −X；
- 冲正 = 原单方向取反，另立单据。

### 3.2 一一映射

| lovelystove | 员工借款 | 说明 |
|---|---|---|
| `LSCoalAccount` | `LoanAccount`（抽象基类） | 余额 + 流水 + 记账/关账原语 |
| `LSFamilyCoalAccount` | `EmployeeLoanAccount` | 一员工一账户；额度快照 + `checkValid` |
| `LSCoalAccountFlow` | `LoanAccountFlow` | 金额带符号、余额快照、记账入口 |
| `LSSystemAccount` | `LoanFundAccount` | 年度政策 + 预算 + 公司应收（单例/年） |
| `LSRegionCoalSummaryAccount` | `DeptLoanSummary`（P2） | 部门额度占用；缺组织层级，先不做 |
| `LSCoalReserveTransaction` | `LoanDisbursement` | 借款/放款单，`created → disbursed` |
| `LSFinishCoalReserveTransaction` | `LoanRepayment` | 还款/冲抵单，`created → posted` |
| `LSCancelCoalReserveTransaction` | `LoanReversal` | 冲正单，已放款单据的撤销 |
| `LSSystemAccountService` | `LoanService` | 当前年度账户、开户、结清 |
| `LSRegionCoalSummaryAccountUpdater` | `EmployeeLoanLifecycle` / 汇总监听器 | 员工生命周期 → 开户/冻结 |

### 3.3 不能照搬的 6 处

| # | 参考模型 | 员工借款 | 原因 |
|---|---|---|---|
| 1 | 系统账户记 `−amount`（剩余库存） | 资金池记 `+amount`（应收） | 两边记的是不同量：库存是“资源余量”，借款是“债权”。若照抄负号，`Σ员工 = 公司` 的对账口径会反号 |
| 2 | 数量 `Double` / `Integer` | 金额 `BigDecimal` + 币种 | 参考模型是吨/个；借款是钱，必须有币种与精度 |
| 3 | 一户一年一账户（`year` + `required`） | 一员工一账户，年度只做政策/报表 | 借款余额跨年结转，按年拆账户会让“未清本金”跨账户悬挂；额度按年重置的需求用 `creditLimit` 调整表达 |
| 4 | `LSRegion` 层级做汇总账户 | `Employee` 无部门/职级 | 直接引用不存在的层级会引入假实体；P2 补组织模型后再加 `DeptLoanSummary` |
| 5 | 额度参数在系统账户（`coalMaxLevel`） | 额度**快照在员工账户**，政策在资金池账户 | 政策调整不应改变历史账户的可用额度语义，且要能解释“当时为什么能借” |
| 6 | 单据 `commit` 后不可再改 | 借款允许部分还款、多次冲正、逾期 | 需要 `outstanding` 归零判定与多张还款单，参考模型没有“部分核销” |

---

## 4. 目标模型

### 4.1 包与类型清单

新建包 `rmb.domain.loan`（与 `expenseaccount` 平级；跨包只依赖 `rmb.domain.organization.Employee` 与 `rmb.domain.Money`）。

| 类型 | 构造 | 说明 |
|---|---|---|
| `LoanAccount` | `abstract entity` | 账户基类：`currency`、`outstanding`、`part _flows`、`getFlows`、`postFlow`、`close`、`checkValid`、`getAvailable` |
| `EmployeeLoanAccount` | `entity extends LoanAccount` | 员工账户：`employee`、`creditLimit`、`frozenReason`、`openedAt`；状态机 `active/frozen/closed` |
| `LoanFundAccount` | `entity extends LoanAccount` | 年度资金池：`year`、`budget`、`defaultEmployeeLimit`、`singleLoanLimit`、`overdueDays`；状态机 `open/closed` |
| `LoanAccountFlow` | `entity` | 流水：`belongs to account`、`document`、`amount`（有符号）、`thisBalance`、`createdDate`、`op post()` |
| `LoanDocument` | `abstract entity` | 单据基类：`commitDate`、`getDescription`、`getSignedAmount`、`getAccount`、`getFundAccount` |
| `LoanDisbursement` | `entity extends LoanDocument` | 放款单：`amount : Money`、`purpose`、`expectedRepayDate`；`created → disbursed → reversed / canceled` |
| `LoanRepayment` | `entity extends LoanDocument` | 还款/冲抵单：`amount : Money`、`method`；`created → posted → reversed` |
| `LoanReversal` | `entity extends LoanDocument` | 冲正单：`reversedDocument`、`reason`；`post()` 反向记账 |
| `LoanCarryForward` | `entity extends LoanDocument` | 年度结转单：旧资金池 `outstanding` 结转到新资金池，保证跨年仍可对账 |
| `EmployeeLoanAccountDAO` | `entity-dao` | `open`（唯一性校验）、`findByEmployee` |
| `LoanFundAccountDAO` | `entity-dao` | `findCurrent`、`openYear` |
| `LoanService` | `service` | 当前资金池、开户、按员工查账、结清 |
| `EmployeeLoanLifecycle` | `entity-events-listener for Employee` | `entityStarted` 开户；`resign` 冻结 |

> 基类用 `abstract entity`（20-entity §1.2 已验证）；`LoanAccount` 不带状态机，由子类的 `domain-behavior` 实现 `postFlow`/`close`——这正是 `LSCoalAccount` 与 `LSFamilyCoalAccount` 的关系。

### 4.2 结构

```
LoanAccount (abstract)
├── EmployeeLoanAccount     1 ──── * LoanAccountFlow
│     employee / creditLimit               │
└── LoanFundAccount         1 ──── *       │ belongs to
      year / budget / policy               │
                                           │ document
LoanDocument (abstract)  ◄──────────────────┘
├── LoanDisbursement   (+ amount)          放款
├── LoanRepayment      (− amount)          还款/冲抵
├── LoanReversal       (∓ 反向)            冲正
└── LoanCarryForward   (+ 结转)            年度结转（只记资金池）
```

### 4.3 账户基类与流水（核心，逐行对应参考模型）

```edl
package rmb.domain.loan {

    import java.math.BigDecimal
    import java.util.Date
    import rmb.domain.Money
    import rmb.domain.organization.Employee
    import static com.uniquesoft.uidl.validation.Validates.*
    import static edu.fudan.mylang.utils.DateUtil.*

    // 对应 LSCoalAccount：只放“余额 + 流水”的公共语义，不放状态机。
    abstract entity LoanAccount {
        currency : String := 'CNY'     // 不加 required：否则会进入所有子类的构造参数序列
        outstanding : BigDecimal := 0bd
        part _flows : LoanAccountFlow[*] opposite account

        op getFlows() : Collection<LoanAccountFlow> {
            #[from LoanAccountFlow as f where f.account = {this}].list
        }
        op getAvailable() : BigDecimal
        op checkValid(additional : BigDecimal) : void
        op postFlow(document : LoanDocument, amount : BigDecimal) : LoanAccountFlow
        op close() : void
    }

    // 对应 LSCoalAccountFlow。$commit → post（去关键字风格，语义不变）。
    entity LoanAccountFlow {
        belongs to account : LoanAccount
        required document : LoanDocument
        required amount : BigDecimal := 0bd   // 有符号：借出 +，回收 −
        thisBalance : BigDecimal := 0bd       // 记账后账户未清本金快照
        createdDate : Date

        op post() : void {
            account.checkValid(amount)                  // 先校验：不依赖调用方事务回滚
            account.outstanding := account.outstanding.add(amount)
            thisBalance := account.outstanding
            createdDate := now
        }
    }
}
```

要点：

- **金额带符号**，一条流水同时表达方向和金额；`LoanFlowType` 枚举可选，用于报表分组（`disbursement/repayment/offset/reversal`），不参与记账。
- 与参考模型的 `$commit` 有一处刻意不同：**先 `account.checkValid(amount)` 再写入**。参考模型是“先改后 `Assert`、靠事务回滚”，借款金额敏感，不让脏余额有机会落库（见 §2.3、§5.3）。
- `thisBalance` 用普通字段而不是 `readonly`：EDL 的 `readonly` 只影响 setter 生成，内部赋值依赖生成器，未验证能写（见 §6 的证据缺口）。

### 4.4 员工账户

```edl
    entity EmployeeLoanAccount extends LoanAccount {
        required employee : Employee          // 同工程强关联，直连（lovelystove: family）
        openedAt : Date                       // 只在 start() 里赋值；不加 readonly，见 §6
        creditLimit : BigDecimal := 0bd      // 额度快照；变更走 changeLimit 留痕
        frozenReason : String

        op getAvailable() : BigDecimal { creditLimit.subtract(outstanding) }

        op checkValid(additional : BigDecimal) : void {
            Assert(outstanding.add(additional).compareTo(0bd) >= 0, '未清本金不能为负')
            Assert(outstanding.add(additional).compareTo(creditLimit) <= 0, '超出员工借款额度')
        }

        domain-behavior Status {
            state active "正常"
            state frozen "冻结"
            state closed "已销户"

            signal postFlow
            signal changeLimit
            signal freeze
            signal unfreeze
            signal close

            start() {
                openedAt := now
                next state active
            }

            on active {
                input postFlow(document : LoanDocument, amount : BigDecimal) : LoanAccountFlow {
                    val flow := create LoanAccountFlow(document, amount, this)
                    flow.post
                    flow
                }
                input changeLimit(newLimit : BigDecimal, reason : String) {
                    Assert(newLimit.compareTo(outstanding) >= 0, '额度不能低于未清本金')
                    creditLimit := newLimit
                }
                input freeze(reason : String) {
                    frozenReason := reason
                    next state frozen
                }
                input close() {
                    Assert(outstanding.compareTo(0bd) == 0, '未结清不能销户')
                    next state closed
                }
            }
            on frozen {
                input unfreeze() {
                    frozenReason := null
                    next state active
                }
                input close() {
                    Assert(outstanding.compareTo(0bd) == 0, '未结清不能销户')
                    next state closed
                }
            }
        }
    }
```

设计说明：

- **状态只有三个**：`active` 可放款可还款；`frozen` 只允许还款/冲正，不放款；`closed` 不声明任何 `input`，用“没有合法动作”近似 final（与 `expense-account` 的 `closed` 同法）。
- 冻结不阻断还款：`postFlow` 在 `frozen` 状态也必须有（否则离职员工无法还钱）。上面的草案只在 `active` 声明了 `postFlow`，**落地时要补到 `frozen`**，并在 `postFlow` 内按金额符号区分“放款 vs 回收”做校验。
- 额度变更 `changeLimit` 只记字段；若要审计，P2 加 `LoanLimitChange` 流水（参考模型没有对应物）。

### 4.5 公司资金池账户（对应 `LSSystemAccount` + `LSSystemCoalAccount`）

```edl
    entity LoanFundAccount extends LoanAccount {
        required year : String
        budget : BigDecimal := 0bd            // 年度借款预算
        // outstanding 继承自 LoanAccount：已放未收，与员工账户同号
        defaultEmployeeLimit : BigDecimal := 0bd
        singleLoanLimit : BigDecimal := 0bd
        overdueDays : Integer := 30

        op getAvailable() : BigDecimal { budget.subtract(outstanding) }
        op checkValid(additional : BigDecimal) : void {
            Assert(outstanding.add(additional).compareTo(budget) <= 0, '超出年度借款预算')
        }

        domain-behavior Status {
            state open "年度开放"
            state closed "已关账"
            signal postFlow
            signal close

            start() { next state open }
            on open {
                input postFlow(document : LoanDocument, amount : BigDecimal) : LoanAccountFlow {
                    val flow := create LoanAccountFlow(document, amount, this)
                    flow.post
                    flow
                }
                input close() { next state closed }
            }
        }
    }
```

与参考模型的差异：**资金池记应收（同号）**，不记剩余库存（异号）。`getAvailable()` 派生剩余预算，不落库，避免两个口径打架。

### 4.6 单据

```edl
    abstract entity LoanDocument {
        commitDate : Date
        op getDescription() : String
        op getSignedAmount() : BigDecimal        // 对账户余额的影响：放款 +，还款 −
        op getAccount() : LoanAccount
        op getFundAccount() : LoanFundAccount
    }

    entity LoanDisbursement extends LoanDocument {
        required account : EmployeeLoanAccount
        required fundAccount : LoanFundAccount
        required amount : Money
        required purpose : String
        expectedRepayDate : Date
        disbursedAt : Date

        op getAccount() : LoanAccount { account }
        op getFundAccount() : LoanFundAccount { fundAccount }
        op getDescription() : String { purpose }
        op getSignedAmount() : BigDecimal { amount.amount }

        domain-behavior Lifecycle {
            state created "待放款"
            state disbursed "已放款"
            state canceled "已撤销"
            state reversed "已冲正"

            signal disburse
            signal cancel
            signal reverse

            start() {
                commitDate := now
                Assert(amount !== null && amount.amount.compareTo(0bd) > 0, '借款金额必须为正')
                next state created
            }

            on created {
                input cancel() { next state canceled }      // 未放款：不产生流水
                input disburse() {
                    Assert(account.isActive, '账户已冻结或销户，不能放款')
                    Assert(amount.currency == account.currency, '借款币种必须与账户币种一致')
                    Assert(amount.amount.compareTo(fundAccount.singleLoanLimit) <= 0, '超过单笔借款上限')
                    account.postFlow(this, amount.amount)
                    fundAccount.postFlow(this, amount.amount)
                    disbursedAt := now
                    next state disbursed
                }
            }
            on disbursed {
                input reverse(reason : String) {
                    (create LoanReversal(this, reason)).post   // 参考：create LSCancel...().commit
                    next state reversed
                }
            }
        }
    }

    entity LoanRepayment extends LoanDocument {
        required account : EmployeeLoanAccount
        required fundAccount : LoanFundAccount
        required amount : Money
        required method : RepaymentMethod     // cash / salaryDeduction / expenseOffset
        postedAt : Date

        op getSignedAmount() : BigDecimal { amount.amount.negate() }
        op getAccount() : LoanAccount { account }
        op getFundAccount() : LoanFundAccount { fundAccount }
        op getDescription() : String { '还款' }

        domain-behavior Lifecycle {
            state created "待入账"
            state posted "已入账"
            state reversed "已冲正"
            signal post
            signal reverse

            start() {
                commitDate := now
                Assert(amount !== null && amount.amount.compareTo(0bd) > 0, '还款金额必须为正')
                next state created
            }
            on created {
                input post() {
                    Assert(amount.currency == account.currency, '还款币种必须与账户币种一致')
                    Assert(amount.amount.compareTo(account.outstanding) <= 0, '还款金额不能超过未清本金')
                    account.postFlow(this, getSignedAmount)
                    fundAccount.postFlow(this, getSignedAmount)
                    postedAt := now
                    next state posted
                }
            }
            on posted {
                input reverse(reason : String) {
                    (create LoanReversal(this, reason)).post
                    next state reversed
                }
            }
        }
    }

    // 年度关账时把旧资金池的未清应收结转到新资金池；参考模型没有对应物（库存不跨年）。
    entity LoanCarryForward extends LoanDocument {
        required fundAccount : LoanFundAccount
        required previousFund : LoanFundAccount
        required carriedAmount : BigDecimal

        op getSignedAmount() : BigDecimal { carriedAmount }
        op getAccount() : LoanAccount { fundAccount }
        op getFundAccount() : LoanFundAccount { fundAccount }
        op getDescription() : String { '年初结转' }

        op post() : void {
            fundAccount.postFlow(this, carriedAmount)
        }
    }

    entity LoanReversal extends LoanDocument {
        required reversedDocument : LoanDocument
        required reason : String

        op getSignedAmount() : BigDecimal { reversedDocument.getSignedAmount.negate() }
        op getAccount() : LoanAccount { reversedDocument.getAccount }
        op getFundAccount() : LoanFundAccount { reversedDocument.getFundAccount }
        op getDescription() : String { '冲正：' + reason }

        op post() : void {
            val acc := reversedDocument.getAccount
            acc.postFlow(this, getSignedAmount)
            reversedDocument.getFundAccount.postFlow(this, getSignedAmount)
        }
    }
```

说明：

- `LoanReversal.post()` 是普通 `op`（参考模型的 `LSCancelCoalReserveTransaction.commit()` 也是普通 `op`），没有自己的状态机，避免多状态机叠加。
- `assert account.isActive` 依赖生成的 `isActive` 布尔 getter（参考模型用 `isFinished`、`isOnjob`，已验证）。
- 冲正还款单会让 `outstanding` 变大，可能冲破额度 → `checkValid` 会拦；这是**预期行为**，错误信息要能解释。
- 放款时两条流水（员工 + 资金池）在同一个 `input` 里，任一条 Assert 失败整体回滚；这依赖事务，见 §5.2。

### 4.7 服务与 DAO

```edl
    entity-dao EmployeeLoanAccountDAO for EmployeeLoanAccount {
        op open(employee : Employee, limit : BigDecimal) : EmployeeLoanAccount {
            Assert(findByEmployee(employee) === null, '该员工已有借款账户')
            create EmployeeLoanAccount(employee)[
                creditLimit := limit
            ]
        }
        op findByEmployee(employee : Employee) : EmployeeLoanAccount {
            #[from EmployeeLoanAccount as a where a.employee = {employee}].uniqueResult
        }
    }

    entity-dao LoanFundAccountDAO for LoanFundAccount {
        op findCurrent() : LoanFundAccount {
            #[from LoanFundAccount as f].list.findFirst[!isClosed]
        }
        op openYear(year : String, budget : BigDecimal, defaultLimit : BigDecimal) : LoanFundAccount {
            Assert(findCurrent() === null, '当前年度资金池已存在')
            create LoanFundAccount(year)[
                budget := budget
                defaultEmployeeLimit := defaultLimit
            ]
        }
    }

    service LoanService {
        inject accountDAO : EmployeeLoanAccountDAO
        inject fundAccountDAO : LoanFundAccountDAO

        // 对应 LSSystemAccountService.getAccount()
        op getCurrentFundAccount() : LoanFundAccount {
            fundAccountDAO.findCurrent
        }

        // 对应 refreshTo(newYear)：关旧开新，员工账户不重建（余额跨年结转）
        op refreshTo(newYear : String, budget : BigDecimal) : LoanFundAccount {
            val current := fundAccountDAO.findCurrent
            val defaultLimit := if (current !== null) current.defaultEmployeeLimit else 0bd
            val next := fundAccountDAO.openYear(newYear, budget, defaultLimit)
            if (current !== null) {
                (create LoanCarryForward(next, current, current.outstanding)).post
                current.close
            }
            next
        }

        op findAccount(employee : Employee) : EmployeeLoanAccount { accountDAO.findByEmployee(employee) }

        op settle(account : EmployeeLoanAccount) : void {
            Assert(account.outstanding.compareTo(0bd) == 0, '未结清不能销户')
            account.close
        }
    }
```

### 4.8 员工生命周期联动

```edl
    entity-events-listener EmployeeLoanLifecycle for Employee {
        inject loanService : LoanService
        inject accountDAO : EmployeeLoanAccountDAO

        on entityStarted() {
            val fund := loanService.getCurrentFundAccount
            if (fund !== null) {
                accountDAO.open(^entity, fund.defaultEmployeeLimit)
            }
        }

        on resign() {
            val account := accountDAO.findByEmployee(^entity)
            if (account !== null && account.isActive && account.outstanding.compareTo(0bd) > 0) {
                account.freeze('离职未清账')
            }
        }
    }
```

注意：离职是 Employee 的终态（R4：本期不引入注销），未清借款的追索只能靠冻结 + 催收报表兜底，不存在后续注销校验点。

注意：`integration.edl` 已有 `EmployeeListener` 监听同一实体。两个监听器并存**有语料证据**（lovelystove 对 `LSRegion` 有两个 `entity-events-listener`），但落地时仍要按 `36-events.md` §4.6 的四条前提自查：宿主是 `domain-behavior`、`entityStarted` 真的会 fire、初始化用 `create X()[...]`、包被 Spring 扫描。

### 4.9 查询与统计

参考模型的 `criteria` / `stat-criteria` 直接对应：

- `LoanDisbursementCriteria`：`account`、`employee`（`self.account.employee`）、`状态`、`commitDate` 区间、`purpose like`；
- `LoanRepaymentCriteria`：同上 + `method`；
- `stat-criteria`：按员工/按月 `sum(self.amount.amount)`、`count`。

报表口径建议全部走**流水**而不是单据：`Σ flow.amount = outstanding` 本身就是对账不变量。

---

## 5. 记账时序与不变量

### 5.1 放款时序（借 → 记 → 汇总）

```
employeeDAO.create(...)                    ← 现有入口
  └─ Employee.start() → entityStarted
       └─ EmployeeLoanLifecycle → 开户（额度快照 = fund.defaultEmployeeLimit）

create LoanDisbursement(account, fund, amount, purpose)
  └─ disburse()
       ├─ 校验：账户 active / 单笔 ≤ singleLoanLimit / 未清+本笔 ≤ creditLimit
       ├─ account.postFlow(+X)  → flow1(thisBalance = 新未清)
       └─ fund.postFlow(+X)     → flow2(thisBalance = 新应收)
```
还款与冲正同构，方向取反。

### 5.2 不变量（每条都应有 `test-case` 断言）

| # | 不变量 | 检验方式 |
|---|---|---|
| I1 | `Σ flow.amount = account.outstanding` | 放款→部分还款→冲正后重算 |
| I2 | 每条 flow 的 `thisBalance` = 记账后的账户余额 | 逐条比对 |
| I3 | `0 ≤ outstanding ≤ creditLimit`、`outstanding ≤ budget` | 超额放款被拒 |
| I4 | `Σ 员工 outstanding = fund.outstanding`（含年初结转） | 多员工 + `refreshTo` 跨年场景 |
| I5 | 一张已放款单据恰好一条记账流水；冲正单再一条 | `getFlows().size` |
| I6 | `closed` 账户不再产生流水；`frozen` 账户不能放款但能还款 | 调用被拒/异常 |
| I7 | 单据金额币种 = 账户币种 | 跨币种放款被拒 |

### 5.3 并发与事务（必须写进实现约定）

- 参考模型的 `$commit` 是“读-改-写”，无锁；借款金额敏感，**记账入口必须跑在事务里**，并对账户行做乐观锁（`@Version` 由运行时/实现侧提供，需查证生成物）。
- 若运行时无版本字段，退路：在 `LoanService` 里用 `newTransactionExecutor` + 重试，或把记账改成单条 `UPDATE ... SET outstanding = outstanding + ?`（实现侧）。
- 这一条不改变模型形状，但决定 §5.1 的两次 `postFlow` 是否原子；建议先做**最小并发用例**再定。

---

## 6. EDL 构造与证据状态

| 构造 | 用法 | 证据 | 备注 |
|---|---|---|---|
| `abstract entity` + `extends` | `LoanAccount` / `LoanDocument` 基类 | 已验证（`20` §1.2；`99`） | 与参考模型 `LSCoalAccount` / `Transaction` 同构 |
| 基类声明无体 `op`，子类 `input` 实现 | `postFlow` / `close` | 已验证（`LSCoalAccountFlow.edl:11` + `LSFamilyCoalAccount.edl`） | 参数名/类型需与基类一致 |
| `part` / `belongs to` / `opposite` | 账户 ↔ 流水 | 已验证（`20`） | 集合变更走 `createAndAddtoX` |
| `domain-behavior` 多状态 + `signal` | 账户/单据 | 已验证（`35`、`36`） | 状态名与 `isXxx` getter |
| `entity-events-listener` | 员工生命周期 | 已验证（`36`） | 四条前提见 §4.8 |
| `entity-dao` / `service` / `criteria` / `stat-criteria` | 入口与查询 | 已验证（`50`、`40`、`45`） | 与 rmb 现有写法一致 |
| `BigDecimal` 运算 | `add / subtract / negate / compareTo` | 部分验证 | `compareTo(0bd)` 已被本工程 `expense-account` 生成物使用；`add/subtract/negate` 是普通方法调用，不依赖运算符映射。**`+`/`-` 运算符仍未验证，草案统一用方法调用** |
| `readonly` 字段在 `op`/`start()` 内赋值 | 账户/单据上会被状态机改写的字段 | 已验证（本工程 `expense-account` 的 `close` 即如此） | 生成代码是 `this.closedAt = closedAt`（同类内直接写字段），`ExpenseAccountTest` 断言关账后 `closedAt` 已定格 |
| `task-entity`（超额告警） | P2 | 编译测试级（`99`） | rmb 已依赖 `edldomain`（含 `TSKTask`），但未在本工程验证 |
| `timer`（逾期扫描） | P2 | 已验证（`38`） | 需要 `batch` 声明 cron |
| `process`（审批流） | P2 | 已验证（`60`） | 审批与记账状态机分离，避免一个实体多状态机 |

**落地前的最小验证清单（1 个临时包即可）**：基类无体 `op` 被 `domain-behavior input` 实现（返回值/参数名一致）、`abstract entity` 子类的构造参数顺序、同一实体挂两个 `entity-events-listener`。

---

## 7. 与 rmb 现有模型的衔接

| 现有构件 | 关系 | 处理 |
|---|---|---|
| `rmb.domain.Money`（`shared.edl`） | 单据金额 | 直接复用；账户账本用 `BigDecimal` + `currency`，避免 `Money` 嵌套算术 |
| `rmb.domain.organization.Employee` | 账户主体 | 直接引用（同工程、同一部署单元）；若将来借款拆成独立 BC，再改 `ref-contract EmployeeRef` + `ref-binding` |
| `Employee` 的 `domain-behavior Status` | 开户/冻结触发 | 依赖 `entityStarted` / `resign` 信号 |
| `rmb.domain.expenseaccount`（stub） | P2 报销冲抵 | 用 `ref-contract ExpenseClaimRef` 引用，不直接依赖 `expenseaccount` 实体；当前该包未完成，先不接 |
| `shared.RefundMethod` | 还款方式 | **不复用**：`RefundMethod` 是退款语义（工资扣回/对公退回），借款需要 `RepaymentMethod { cash, salaryDeduction, expenseOffset }`，语义不同 |
| `integration.edl` | 员工→账号联动 | 新增独立监听器，不改现有文件（避免职责混淆） |
| `HibernateApplicationContext-test.xml` | 测试扫描 | 加 `rmb.domain.loan.impl` 到 `packagesToScan`，加 `rmb.domain.loan` 到 `component-scan` |

---

## 8. 实施阶段

| 阶段 | 内容 | 验收 |
|---|---|---|
| P0 | `LoanAccount` + `LoanAccountFlow` + `EmployeeLoanAccount` + `LoanFundAccount` + `LoanDisbursement` + `LoanRepayment` + `LoanReversal` + DAO + `LoanService` | `./build.sh` 通过；`test-case` 覆盖 I1–I3、I5 |
| P1 | `EmployeeLoanLifecycle`（开户/冻结）、`criteria` / `stat-criteria`、结清与销户 | 监听器副作用用例（必须走真实创建入口）；I4、I6 |
| P2 | 逾期 `timer` + 告警 `task-entity`、部门汇总（依赖组织模型）、报销冲抵、额度变更留痕、利息 | 各自最小用例 |

每个阶段都要：`./build.sh`（生成 + javac + 测试）→ 只有真正跑过才说“完成”。

测试用例草案（`src/test/model/EmployeeLoanAccountTest.edl`）：

1. 员工创建 → 借款账户自动开通，额度 = 政策默认值；
2. 放款 → `outstanding`、`flow.thisBalance`、`fund.outstanding` 三处一致；
3. 超过单笔上限 / 超过总额度 / 冻结账户放款 → 被拒且余额不变；
4. 部分还款 → 余额递减，可重复；
5. 还款超过未清本金 → 被拒；
6. 冲正放款单 → 余额恢复，原单 `reversed`，流水两条；
7. 结清后销户 → `closed`，再放款被拒；
8. 离职冻结 → 不能放款、可以还款。

---

## 9. 待确认的决策

1. **账户粒度**：一人一户（推荐）还是一人一年一户？后者更贴参考模型，但跨年未清余额要额外结转。
2. **额度来源**：资金池默认额度快照（推荐，P0 可跑）／职级工龄规则（需补 HR 字段）／逐笔审批（额度只作校验上限）。
3. **公司侧是否双边记账**：保留 `LoanFundAccount`（推荐，可对账、可做预算）还是只用 `stat-criteria` 从员工流水派生总额（更轻，但没有预算/关账语义）。
4. **超额策略**：个人额度硬拒绝（推荐）；公司预算硬拒绝还是告警放行（参考模型是先建任务再 `Assert`，即硬拒绝）。
5. **报销冲抵是否在 P0**：依赖 `expense-account` 完成度；若在，需要先定 `ExpenseClaimRef` 的契约字段。
