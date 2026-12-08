# EDL Case 任务调度 DSL 实施计划

**交接目标**　在 EDL 编译器与运行时 workspace 实现一条端到端路径：编译 Case 声明 → 生成监听与任务调度服务 → 在业务操作成功时把待办落入现有任务表 → 由办理人从自己的待办推进业务。用备用金模式作为可执行验收样例。本版语法已在目标 workspace 实现，RMB 的申请、报销和资金安排已完成 Case 化迁移。

## 1. 意图与范围

当前 EDL 的 `task-entity` 从实体事件生成任务，`process` 的人工节点由工作流引擎派单。逐个检查这些定义能回答某个事件做了什么，很难发现“业务还没结束，但接下来谁都没有待办”。例如借款 3,500 元，第一张报销认账 3,300 元后本张已经结清。申请仍是已放款，申请状态没有迁移，员工还有 200 元需要处理。

本版让建模者在一个 Case 中看到每个稳定状态及其业务分支，由哪些任务、子 Case 或工作流节点承接。某笔业务可以同时有多位办理人。放款后的员工填报与出纳流水核对各有自己的生命周期。产出包括编译器语法、校验、代码生成、运行时支持、自足的备用金 fixture 和语言用法说明。业务终点取借款经济结清，证据核对按安排继续。期限、逾期升级与 UC3 法律关闭另有业务边界。

**两项业务边界**　正余额且无活动报销单、无在途退款时，样例拟给借款人派“继续报销或发起结清”。这是验证语言能力的假设，生产启用仍须业务确认。有材料或在审批中的报销单与退款并存时，余额和安排金额如何协调尚待 UC-01-03 裁决。该分支须能被报告为未覆盖。语言可保证派单和交接，限时到达终态还取决于办理人、外部事实和时限政策。

## 2. 执行模型

- 每个 Case 定义生成一个无状态服务。`(定义标识, 宿主 ID)` 标识逻辑实例；`where` 决定适用对象。申请是稳定宿主，`lifecycle` 可指向其当前形式。修订替换形式时沿用申请身份。首版从领域事实和持久化任务恢复，无需为每笔申请复制一份业务状态机。
- **谁生成任务**　`task` 在 Case 内定义任务，`activate` 让本 Case 对任务的创建、指派、复用、销办负责。已有 TSKTask、任务扩展及流程参与者适配优先复用。
- **谁负责交接**　`handled by ChildCase(object)` 声明一个关联对象承接当前工作。子 Case 独立订阅变化、独立派单，父方只核对对象、适用条件及承接结果。`handled by workflow … at node` 同理。业务提交事件启动现有工作流，节点创建审批任务。两种 `handled by` 都只读，禁止生成“父方再调度一次”或“查不到就启动”的副作用。
- **何时检查**　同一次业务操作可能按顺序认账、记入往来、结清本张和创建安排。事务内收集受影响的 Case 键并去重。待业务事实稳定，先计算并落地各 Case 自有任务，再校验跨 Case 和流程交接，最后提交。事件先后顺序不应改变结果。采用异步实现时，须提供可持久化重试与清楚的可见性边界；首版建议同步事务实现。
- **任务身份**　同一逻辑 Case、同一任务声明同一时刻至多一个活动实例。持续激活复用原任务，离开后成功销办，再次激活另开一轮并保留历史。目标是任务的业务办理对象，可以与宿主不同。初次指派时解析负责人，重复求值尊重已有合法改派。
- **终局**　`end` 结束本 Case 的任务义务。`quiescent` 表示本轮工作已完成，后续合法迁移仍可重开。子 Case 即使失去父方当前的承接引用，仍按自己的事实继续工作。

## 3. 初步语法及编译约定

| 写法 | 含义和实现要点 |
|---|---|
| `case C for T x where … lifecycle …` | 在包内声明。定位宿主类型、适用条件与唯一状态机，状态名链接到实际 EDL 声明。 |
| `task K "名称" { target … owner … actions … }` | 创建 Case 自有的具名任务类型。目标、初始参与者和办理入口具备类型。动作引用项目适配的命令，办理仍经原动作的权限和业务守卫。开放动作本身不会完成任务。 |
| `state s => activate K` | 当前分支要求 K 生效。多个互斥分支可以选同一个 K，状态变化后 K 若持续有效，保留同一条任务。 |
| `match (e1, e2) { (some v, none) when g => … }` | 选择值在每次求值中各读取一次。首版支持可空引用的 `some v` / `none`、枚举值、布尔守卫和兜底。绑定变量仅在该分支的守卫与右侧可见。按声明顺序选第一条命中规则。 |
| `handled by C(obj)` | obj 应唯一且适用 C，目标 Case 的义务由其自身负责。需要附加守卫时用显式变量，如 `let fund = …`、`require fund.isPending`、`handled by AdvanceFund(fund)`。 |
| `handled by workflow P(field = value, …) at node` | 按关联条件定位本轮唯一活动流程，并核对当前节点及该节点的在办任务。等号是字段匹配。审批人和结果仍归 P。 |
| `require`、`violation`、`unresolved` | 分别表示应成立的断言、已知非法组合、尚待业务裁决的组合。后者产生具名覆盖诊断，不能视为验收通过，也不能据此自动退款、取消并存单据或派给任意人员。 |
| `watch T x via …` | 建议首版显式声明跨对象变更如何反查受影响的宿主键。创建、迁移、关联替换或移除都要能定位宿主，关系变更取前后键的并集。 |

**Xbase 边界**　将 `match` 和分支结果做成 Case 声明的 Xtext AST。选择表达式、守卫、目标和人员表达式复用 Xbase；守卫要求 Boolean。Java 生成器用局部变量保存选择值，按分支生成条件与绑定。首版只在 Case 分支中支持该语法。有限枚举和有无组合可做静态覆盖检查，带任意 Xbase 守卫的分支只覆盖条件成立的部分。重复分支、被前置无条件模式遮蔽的分支、缺状态和缺模式均给源码定位。显式 `unresolved` 应可生成用于讨论的 fixture，同时在覆盖报告中保留待裁决项。

## 4. 备用金模式示例

下面的查询和动作均为**样例绑定名**，由 fixture 映射到领域对象或受保护的应用入口。`oneArrangement` 要求按来源申请与用途唯一，查不到或多笔应给出交接诊断。`activeFiling` 指未作废且未结清的本申请报销单。`openRefund` 指已发起且尚未登记退款事实的安排。跨模块解析由集成层或契约适配提供。示例中的多个声明块可分别放在所属模块。

### 4.1 申请 Case

```edl
case AdvanceApplication for ExpenseApplication app
    where app.category == advance
    lifecycle app.currentProposal.advanceForm.Lifecycle {

    watch AdvanceApplicationForm f via applicationOf(f)
    watch ReimbursementOrder r     via sourceApplication(r)
    watch ExpenseCurrentAccount a  via sourceApplication(a)
    watch FundArrangement f        via sourceApplication(f)

    task SubmitApplication "备用金申请待提交" {
        target app
        owner participant(app.applicant)
        actions editApplication, submitApplication, abandonApplication
    }
    task ReviseApplication "备用金申请被驳回待修改" {
        target app
        owner participant(app.applicant)
        actions reviseApplication, resubmitApplication, abandonApplication
    }
    task ResolveBalance "继续报销或发起结清" {
        target app
        owner participant(app.applicant)
        actions openAdvanceFiling, initiateRefund
    }

    state draft {
        when app.currentProposal.sequenceNo == 1 => activate SubmitApplication
        otherwise                                => activate ReviseApplication
    }
    state rejected => activate ReviseApplication

    state pending =>
        handled by workflow ExpenseApplicationApproval(
            form = app.currentProposal.advanceForm
        ) at pendingApproval

    state awaitingFund {
        let fund = oneArrangement(app, disbursement)
        require fund.isPending
        handled by AdvanceFund(fund)
    }

    state disbursed {
        match (activeFiling(app), openRefund(app)) {
            (some filing, none) => handled by AdvanceFiling(filing)

            (none, some refund) when refund.isPending || refund.isDeclared =>
                handled by AdvanceFund(refund)
            (none, some refund) =>
                violation "本次退款匹配办理结束后仍未登记退款"

            (none, none) when balance(app) > 0 => activate ResolveBalance
            (none, none) => violation "余额方向与承接对象不一致"

            (some filing, some refund) =>
                unresolved "在途报销与退款并存，收付金额与余额如何协调"
        }
    }

    state economicallySettled {
        require balance(app) == 0
        end
    }
    state abandoned => end
}
```

申请首次创建才激活 SubmitApplication。驳回后另建草稿形式仍由同一 ReviseApplication 承接。申请已放款时，新增报销单、报销单作废或结清、退款安排成立或往来余额变化均可改变分支。预建首张草稿失败允许放款成立，样例假设下由 ResolveBalance 提供进入填报或退款的入口。

### 4.2 报销单 Case

```edl
case AdvanceFiling for ReimbursementOrder filing
    where isAdvanceSource(filing)
    lifecycle filing.Lifecycle {

    let app = sourceApplication(filing)
    watch ExpenseCurrentAccount a via activeFilingsOf(sourceApplication(a))
    watch FundArrangement f       via activeFilingsOf(sourceApplication(f))

    task FillOrder "备用金报销单待填报" {
        target filing
        owner participant(filing.applicant)
        actions editFiling, submitFiling, abandonFiling
        action initiateRefund(app) when isEmptyNeverSubmitted(filing)
    }
    task ReviseOrder "备用金报销单被驳回待修改" {
        target filing
        owner participant(filing.applicant)
        actions editFiling, resubmitFiling, abandonFiling
    }

    state draft {
        when filing.rejectedAt == null => activate FillOrder
        otherwise                      => activate ReviseOrder
    }
    state submitted =>
        handled by workflow ReimbursementApproval(
            filing = filing, roundNo = filing.roundNo
        ) at pendingApproval

    state effective {
        when balance(app) < 0 {
            let fund = oneArrangement(app, supplement)
            require fund.isPending
            handled by AdvanceFund(fund)
        }
        otherwise => violation "认账办理结束时，本张报销应已结清"
    }

    state settled   => end
    state abandoned => end
}
```

空白草稿可通过既有结清入口发起全额退款，自动作废由领域规则判定。有材料的草稿不能套用该规则。补付安排的来源是原申请。认账后的余额为正时本张即结清，由申请重新决定去向；为零时借款也经济结清。

### 4.3 资金安排 Case

```edl
case AdvanceFund for FundArrangement fund
    where isAdvanceSource(fund)
    lifecycle fund.Status {

    let app = sourceApplication(fund)

    task MakePayment "资金安排待办理" {
        target fund
        owner duty.cashier
        actions declarePayment
    }
    task MakeRefund "备用金退款待办理" {
        target app
        owner participant(app.applicant)
        actions declareRefund(app)
    }
    task MatchStatement "资金安排待匹配" {
        target fund
        owner duty.cashier
        actions importStatements, autoMatch, manualMatch
    }

    state pending {
        match fund.purpose {
            disbursement => activate MakePayment
            supplement   => activate MakePayment
            refund       => activate MakeRefund
        }
    }
    state declared => activate MatchStatement
    state matched  => quiescent
}
```

退款任务宿主是本笔安排，办理目标是原申请，归借款人。安排声明已办理时交出纳匹配。退款待匹配到账才登记退款，付款执行确认即登记放款或补付。匹配失败沿用旧任务，合法解除后开启新的核对轮次。已用于退款登记的匹配沿用现有解除门禁。

## 5. 实现顺序与交付检查点

目标仓库以执行者实际 checkout 为准，以下编译器路径相对该仓库。先读目标仓库的 AGENTS.md。业务参照来自独立仓库 rmb-edl；不要把语言仓库自带的 rmb/ 骨架当作现行业务模型。

1. **打通一个可执行切片。** 从资金安排的 pending → declared → matched 开始。以 `lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/Edl.xtext`、`jvmmodel/TaskEntityInferrer.xtend` 和 `validation/TaskEntityValidator.xtend` 为入口，复用真实任务壳、负责人和完成 API。生成的代码须能编译，并在事务测试中观察到按人分派的待办。
2. **实现任务身份与事务处理。** 为 Case 管理的任务持久化宿主键、声明键及激活轮次，复用现有存储或扩展表。对同一宿主串行求值或用数据库唯一约束配合冲突重试，避免“先查再建”竞态。以已有活动任务集合与本次激活集合的差异决定创建、复用、销办。重复销办应安全。事务内以状态的最终快照为准；业务失败则一并回滚。支持由业务事实重算单一 Case，用于重启恢复和验收。
3. **加入条件、模式与反向定位。** 实现 Xbase 作用域、类型和 Case 静态校验。宿主创建、状态机迁移及绑定路径替换应能触发调度。对跨实体查询配置 watch 或等价的可验证依赖，允许反查零个、一个或多个宿主。尤其验证报销单 settle：当前 EDL 迁移不显式 emit settled，不能假定名为 settled 的事件存在。可在生成的状态迁移代码标记受影响键，或接入等价的可靠变更通知。事务内聚合键，在业务办理完成处统一求值。
4. **实现只读承接检查。** 从关联实体、流程实例、token 与任务扩展取得实际承接关系。父级不调用子服务派单，不调用 startApproval。诊断区分“缺少/重复业务对象”“缺少/重复流程实例”“节点或负责人不符”“承接方缺在办任务”。对 end、quiescent 和 unresolved 的显示与运行结果做独立断言。面对未知业务组合，不得仅因父 Case 无法判定就销掉子 Case 的任务。
5. **完成备用金 fixture、迁移说明与规范。** 在编译器仓库自足 fixture 中实现上述绑定与审批入口。写明如何以新 Case 接替旧 task-entity 的创建与销办，保证每项工作只有一个写入者；保留工作流原启动路径。列出既有目标查询、任务类型、审计历史和在办任务的兼容处理。实际 RMB 生产切换及历史数据回填按单独迁移实施。更新目标仓库的语言文档、构造索引及相关金样。

## 6. 验收矩阵

| 场景 | 从状态与任务表同时核对 |
|---|---|
| 草稿、两轮驳回、重提、作废 | 草稿一条，成功提交后归零，每轮审批一条；修订替换形式保留本轮修改任务；旧轮次办结可查。 |
| 放款确认 | 一次确认后同时有员工填报、出纳待匹配。父申请离开 awaitingFund 后，资金任务继续。缺少出纳或审批人时按现有门禁回滚。 |
| 已放款 3,500，报销 3,300 | 本张结清，申请状态不变。员工得到且只得到一条余额跟进任务（样例假设）；新建下一张或发起退款即交接。 |
| 无消费全退、财务代发起、部分报销后退款 | 空白草稿按规则作废。退款待办归借款人，声明后归出纳核对，匹配到账才冲减余额。 |
| 报销 3,500 或 4,000 | 等额时直接平账；超出时形成 500 元补付。补付确认后申请和本张都结清，流水待匹配仍存。 |
| 自动匹配失败、解除匹配 | 失败保留原任务及 ID；合法解除后新建本轮任务；已登记退款禁止解除。 |
| 重复投递、并发投递、事务回滚、服务重启 | 同一活动任务唯一；失败办理保留原任务；重启重算结果一致，已结束历史不被覆盖。 |
| 承接缺陷 | 去掉安排创建、流程启动、子方派单分别得到不同诊断。检查本身不创建安排、任务或工作流。 |
| 负例编译与待裁决分支 | 未列状态、缺模式、遮蔽、变量越域、类型不符、流程节点错误均有定位。未裁决并存情形在覆盖结果中可见。 |

**验收命令**　按目标仓库现行入口先构建 CLI 和运行时，再跑解析器、黑盒生成/诊断及可执行 fixture，最后跑根目录全量构建。当前语言仓库对应入口如下。

```sh
(cd lang-edl/cli && mvn package -DskipTests)
./edl-runtime/build.sh
(cd lang-edl/cli && mvn test)
(cd lang-edl/compiler-tests && mvn test)
./build.sh
```

交付时列出实现路径、实际通过的命令、生成 Java 的代表片段、按办理人观察到的任务交接，以及尚待裁决的业务分支。仅能解析 DSL 或输出 Java 源文件不足以证明调度可用。

## 7. 实现参照

- 语言仓库：`language/35-state-machine.md`、`language/60-process.md`、`language/65-task-entity.md`、`lang-edl/compiler-tests/README.md`。重点复用 process-task fixture 已有的任务运行时装配。
- RMB 的三个待办定义：[申请](../domain/src/model/authorder/integration/advance-application-case.edl)、[报销](../domain/src/model/reimbursement/integration/reimbursement-cases.edl)、[资金安排](../domain/src/model/fundexecution/integration/fund-arrangement-case.edl)。
- RMB 的工作流与跨对象编排：[申请审批](../domain/src/model/authorder/approval-process.edl)、[报销审批](../domain/src/model/reimbursement/approval-process.edl)、[认账分流](../domain/src/model/reimbursement/integration/reimbursement-integration.edl)、[放款与退款入口](../app/core/src/main/java/rmb/app/core/fund/FundMatchOrchestrator.java)。
- 业务验收：[备用金全程待办验收](../domain/src/test/acceptance/e2e/UC0101AdvanceFullCycleE2EAcceptanceTest.edl)、[退款、补付与平账验收](../domain/src/test/acceptance/expense-authorization/UC0103AdvanceSettlementAcceptanceTest.edl)、[结清用例及未决事项](../domain/spec/modules/module-01-expense-authorization/use-cases/UC-01-03-备用金结清.md)。
