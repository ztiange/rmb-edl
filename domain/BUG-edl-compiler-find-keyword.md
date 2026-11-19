# EDL 编译器缺陷报告：`find` 关键字引发内部崩溃并吞掉语法错误

> 报告方：rmb-edl（报销领域 EDL 工程）
> 日期：2026-11-12
> 严重度：高——用户拿不到真实错误信息，排查成本极高
> 状态：**已修复并复验通过**（2026-11-12，详见 §9）；修复目前在 lang-edl-v5 工作树未提交

---

## 1. 摘要

把 DAO 操作命名为 `find`（EDL 保留字）时：

- **声明侧** `op find(...)` 单独存在 → 正常报解析错误，退出码 1；
- **一旦有调用侧** `xxxDAO.find(...)` → 编译器抛 `IllegalArgumentException: cannot get inferred jvm element for proxy type`，退出码 3，**且原本的解析错误一条都不输出**。

用户看到的是一条指向无关位置的内部异常，真实原因（`find` 是保留字、不能作操作名）完全不可见。

---

## 2. 环境

| 项 | 值 |
|---|---|
| 编译器 | `~/.vscode/extensions/langlab.edl-vscode-0.2.4/resources/edl-compiler.jar` |
| JDK | 21.0.6-tem |
| `edlconfig.json` | `{"startStateMachineInSuperTypeOnCreation": true, "persistenceApi": "jakarta"}` |
| 平台 | macOS arm64 |

---

## 3. 最小可复现用例（自包含，仅依赖 EDL 运行时）

`model/repro.edl`：

```edl
package demo {

    entity Foo {
        readonly required code : String
    }

    entity-dao FooDAO for Foo {
        op find(code : String) : Foo {
            #[from Foo as f where f.code = {code}].uniqueResult
        }
    }

    service StubProfile {
        inject fooDAO : FooDAO

        op costCenterOf(employeeId : String) : String {
            fooDAO.find(employeeId)?.code
        }

        op payeeAccountOf(employeeId : String) : String {
            fooDAO.find(employeeId)?.code
        }
    }
}
```

复现命令（`$CP` 为含 EDL 运行时的 classpath）：

```bash
java -jar edl-compiler.jar \
  --ignore-classpath-models \
  --base-dir "$DIR" \
  --output-dir "$DIR/out" \
  --classpath "$CP" \
  "$DIR/model"
```

### 实际行为

退出码 **3**，输出：

```
INFO  Validate and generate.
INFO  install derived state for :file:.../model/repro.edl
INFO  Build took 709ms.
ERROR compilation aborted
java.lang.IllegalArgumentException: cannot get inferred jvm element for proxy type:
  edu.fudan.lang.edl.edl.impl.EntityImpl@7574d4ad (eProxyURI: file:.../model/repro.edl#|14)
	at edu.fudan.lang.edl.jvmmodel.EdlJvmAssociatons.getJvmElements(EdlJvmAssociatons.java:369)
	at edu.fudan.lang.edl.jvmmodel.EdlJvmAssociatons.getInferredInterfaceType(EdlJvmAssociatons.java:249)
	at edu.fudan.lang.edl.typesystem.EdlTypeComputer._computeTypes(EdlTypeComputer.java:177)
	...
```

注意两点：

1. **没有 `Validating: 'repro.edl'` 这一行**——链接阶段先崩溃，校验根本没跑，所以解析错误被完全吞掉。
2. 代理 URI 片段 `#|14` 指向文件第 14 个字符（`package demo {` 之后的空行），**那里没有任何实体声明**。真实工程里同样如此（`external-stub.edl#|227` 落在 import 区）。这个偏移量对定位毫无帮助，反而误导。

### 期望行为

报出干净的语法/校验错误并指出真实原因，例如：

```
ERROR: no viable alternative at input 'find' (file:.../repro.edl line: 8 column: 12)
```

退出码 1，不抛内部异常。最好进一步提示「`find` 是保留字，不能用作操作名」。

### 对照：改名后正常

把 `find` 全部改成 `findByCode`（声明侧与调用侧同步），同一命令退出码 **0**，正常生成 `Foo.java` / `FooDAO.java` / `StubProfile.java` 及 `impl` / `proxy` / `events`。

---

## 4. 触发条件矩阵（逐项 bisect 的实测结果）

| # | 声明侧 `op find` | 调用侧 `xxx.find(...)` | `service implements Java接口` | 安全导航 `?.` | 结果 |
|---|---|---|---|---|---|
| 1 | 有 | 无 | — | — | 干净解析错误，exit 1 |
| 2 | 有 | 无（service 体不调用） | 有 | — | 干净解析错误，exit 1 |
| 3 | 有 | 有 | 有 | 有 | **崩溃，exit 3，无解析错误** |
| 4 | 有 | 有 | **无**（普通 service） | 有 | **崩溃，exit 3** |
| 5 | 有 | 有 | 有 | **无** | **崩溃，exit 3** |

结论：

- **触发点是调用侧**，不是声明侧；
- 与 `implements`、安全导航、多文件、实体数量**均无关**；
- 单文件、一个实体、一个 DAO、一个 service 即可复现。

真实工程中的原始触发文件是 `src/model/external-stub.edl`，其中两个 DAO 操作命名为 `find`：

```edl
op find(employeeId : String, currency : String) : QuotaRuleFixture { ... }
op find(costCenter : String, currency : String) : BudgetFixture { ... }
```

调用侧在同一个文件的桩 service 里（`quotaDAO.find(...)` / `budgetDAO.find(...)`）。

---

## 5. 根因分析

### 5.1 崩溃路径

调用侧 `fooDAO.find(employeeId)` 中 `find` 是保留字，无法作为特征名解析。ANTLR 错误恢复把这段文本重新解释为 `find Entity(id)` 表达式（`EFindEntityExpression`），其 `declaringType` 是一个**未解析的 Entity 代理**。

随后在链接/作用域阶段计算该表达式类型时崩溃。栈关键帧：

```
XbaseTypeComputer._computeTypes(XbaseTypeComputer.java:1227)      ← 特征调用
  → AbstractTypeComputationState.getLinkingCandidates
  → FeatureScopes.createFeatureCallScopeForReceiver(FeatureScopes.java:216)
  → AbstractTypeComputationState$1.getActualType
  → EdlTypeComputer._computeTypes(EdlTypeComputer.java:177)        ← EFindEntityExpression 分派
  → EdlJvmAssociatons.getInferredInterfaceType(EdlJvmAssociatons.java:249)
  → EdlJvmAssociatons.getJvmElements(EdlJvmAssociatons.java:369)   ← 抛异常
```

即：崩溃发生在**为特征调用求接收者类型**时，而不是在校验阶段。这解释了为什么校验没跑、解析错误没输出。

### 5.2 缺少 proxy 守卫的分派

`lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/typesystem/EdlTypeComputer.xtend:131`

```xtend
def dispatch computeTypes(EFindEntityExpression expression, ITypeComputationState state){
    state.withNonVoidExpectation.computeTypes(expression.idExpression);
    state.acceptActualType(
        state.referenceOwner.toLightweightTypeReference(
            expression.declaringType.inferredInterfaceType   // ← declaringType 可能是 proxy
        ))
}
```

**紧邻的上一个分派已经有正确的守卫写法**（同文件 `ECriteriaCall`，约 115–128 行）：

```xtend
def dispatch computeTypes(ECriteriaCall expression, ITypeComputationState state){
    if (expression.declaringType !== null){
        if (expression.declaringType.eIsProxy){
            return;                                          // ← 正是这里缺的守卫
        }
        state.acceptActualType(
            state.referenceOwner.toLightweightTypeReference(expression.declaringType.inferredInterfaceType)
        )
    }else{
        state.acceptActualType(state.referenceOwner.newAnyTypeReference)
    }
}
```

`EFindEntityExpression` 分派漏了同样的 `eIsProxy` 判断。

### 5.3 抛异常点

`lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EdlJvmAssociatons.xtend:196-203`

```xtend
override getJvmElements(EObject sourceElement) {
    //ensure jvmmodel inferred
    if (sourceElement.eIsProxy){
        throw new IllegalArgumentException("cannot get inferred jvm element for proxy type: " + sourceElement)
    }
    sourceElement.eResource.contents
    super.getJvmElements(sourceElement)
}
```

这里把「源元素未解析」当成编程错误直接抛出。在**错误恢复**场景下，未解析代理是预期内的中间状态，不应该让整次编译 abort。

---

## 6. 修复建议（按优先级）

1. **补守卫（最小改动，直接消除崩溃）**
   在 `EdlTypeComputer.xtend:131` 的 `EFindEntityExpression` 分派里照抄 `ECriteriaCall` 的写法：`declaringType` 为 null 或 `eIsProxy` 时退回 `newAnyTypeReference` / 直接 return，让校验阶段去报真实的解析错误。

2. **审计同类分派**
   `EdlTypeComputer` 中所有调用 `inferredInterfaceType` 的分派都应检查 proxy 守卫是否齐全。已知 `acceptEntityType`（约 187 行，供 `ref-resolve` 使用）也直接取 `entity.inferredInterfaceType`，其入参来自 `RefModel` 的绑定来源，同样可能拿到代理，建议一并加守卫。

3. **降级 `getJvmElements` 的失败语义**
   对 proxy 返回空集合 / null，由调用方决定退化为 any 类型，而不是抛 `IllegalArgumentException` 中止整次编译。保留异常用于真正的内部不一致。

4. **改善错误恢复的诊断**
   即使崩溃被修掉，`find` 作为操作名目前只报 `no viable alternative at input 'find'`，不说明它是保留字。建议在关键字冲突时给出明确提示（「`find` 是保留字，请改用其他名称或用 `^find` 转义」——若 `^` 转义对操作名适用）。

5. **代理 URI 片段**
   崩溃信息里的 `#|<offset>` 指向的并不是实体声明位置，对定位无帮助。若保留该信息，应改为指向真实源元素或干脆省略。

---

## 7. 业务侧规避（已实施）

rmb-edl 已把两个 DAO 操作改名，编译与测试恢复全绿（40/40）：

| 原名 | 现名 | 位置 |
|---|---|---|
| `QuotaRuleFixtureDAO.find` | `ruleFor` | `src/model/external-stub.edl` |
| `BudgetFixtureDAO.find` | `budgetFor` | `src/model/external-stub.edl` |

**约定**：EDL 模型中不要用 `find` 作操作名。本工程实测踩过的保留字还有 `batch`、`order`、`id`、`next`（均导致解析失败，已改名规避）；`state`、`match`、`group`、`void`、`port`、`ref` 属推测需避开，未逐一实测。

---

## 8. 附：完整崩溃栈（自包含最小用例）

```
java.lang.IllegalArgumentException: cannot get inferred jvm element for proxy type: edu.fudan.lang.edl.edl.impl.EntityImpl@7574d4ad (eProxyURI: file:/tmp/edl-bug-repro/v-noimpl/model/repro.edl#|14)
	at edu.fudan.lang.edl.jvmmodel.EdlJvmAssociatons.getJvmElements(EdlJvmAssociatons.java:369)
	at edu.fudan.lang.edl.jvmmodel.EdlJvmAssociatons.getInferredInterfaceType(EdlJvmAssociatons.java:249)
	at edu.fudan.lang.edl.typesystem.EdlTypeComputer._computeTypes(EdlTypeComputer.java:177)
	at edu.fudan.lang.edl.typesystem.EdlTypeComputer.computeTypes(EdlTypeComputer.java:314)
	at org.eclipse.xtext.xbase.typesystem.internal.AbstractTypeComputationState.doComputeTypes(AbstractTypeComputationState.java:124)
	at org.eclipse.xtext.xbase.typesystem.internal.AbstractTypeComputationState.computeTypes(AbstractTypeComputationState.java:112)
	at org.eclipse.xtext.xbase.typesystem.internal.AbstractTypeComputationState$1.getActualType(AbstractTypeComputationState.java:401)
	at org.eclipse.xtext.xbase.scoping.batch.FeatureScopes.createFeatureCallScopeForReceiver(FeatureScopes.java:216)
	at org.eclipse.xtext.xbase.scoping.batch.FeatureScopes.createFeatureCallScope(FeatureScopes.java:93)
	at org.eclipse.xtext.xbase.scoping.batch.AbstractFeatureScopeSession.createFeatureCallScope(AbstractFeatureScopeSession.java:178)
	at org.eclipse.xtext.xbase.scoping.batch.AbstractFeatureScopeSession.getScope(AbstractFeatureScopeSession.java:49)
	at org.eclipse.xtext.xbase.typesystem.internal.ScopeProviderAccess.getCandidateDescriptions(ScopeProviderAccess.java:143)
	at org.eclipse.xtext.xbase.typesystem.internal.AbstractTypeComputationState.getDescriptions(AbstractTypeComputationState.java:431)
	at org.eclipse.xtext.xbase.typesystem.internal.AbstractTypeComputationState.getLinkingCandidates(AbstractTypeComputationState.java:407)
	at org.eclipse.xtext.xbase.typesystem.computation.XbaseTypeComputer._computeTypes(XbaseTypeComputer.java:1227)
	at edu.fudan.lang.edl.typesystem.EdlTypeComputer.computeTypes(EdlTypeComputer.java:329)
	at org.eclipse.xtext.xbase.typesystem.internal.AbstractTypeComputationState.doComputeTypes(AbstractTypeComputationState.java:124)
	at org.eclipse.xtext.xbase.typesystem.internal.ExpressionTypeComputationState.doComputeTypes(ExpressionTypeComputationState.java:60)
	at org.eclipse.xtext.xbase.typesystem.internal.AbstractTypeComputationState.computeTypes(AbstractTypeComputationState.java:112)
	at org.eclipse.xtext.xbase.typesystem.computation.XbaseTypeComputer._computeTypes(XbaseTypeComputer.java:496)
	at edu.fudan.lang.edl.typesystem.EdlTypeComputer.computeTypes(EdlTypeComputer.java:335)
	at org.eclipse.xtext.xbase.typesystem.internal.AbstractTypeComputationState.doComputeTypes(AbstractTypeComputationState.java:124)
	at org.eclipse.xtext.xbase.typesystem.internal.AbstractTypeComputationState.computeTypes(AbstractTypeComputationState.java:112)
	at org.eclipse.xtext.xbase.typesystem.internal.AbstractRootTypeComputationState.computeTypes(AbstractRootTypeComputationState.java:33)
	at org.eclipse.xtext.xbase.typesystem.internal.LogicalContainerAwareReentrantTypeResolver._computeTypes(LogicalContainerAwareReentrantTypeResolver.java:852)
	at org.eclipse.xtext.xbase.typesystem.internal.LogicalContainerAwareReentrantTypeResolver.computeTypes(LogicalContainerAwareReentrantTypeResolver.java:717)
	at org.eclipse.xtext.xbase.typesystem.internal.LogicalContainerAwareReentrantTypeResolver.computeMemberTypes(LogicalContainerAwareReentrantTypeResolver.java:922)
	at org.eclipse.xtext.xbase.typesystem.internal.LogicalContainerAwareReentrantTypeResolver._computeTypes(LogicalContainerAwareReentrantTypeResolver.java:911)
	at org.eclipse.xtext.xbase.typesystem.internal.LogicalContainerAwareReentrantTypeResolver.computeTypes(LogicalContainerAwareReentrantTypeResolver.java:711)
	at org.eclipse.xtext.xbase.typesystem.internal.LogicalContainerAwareReentrantTypeResolver.computeTypes(LogicalContainerAwareReentrantTypeResolver.java:703)
	at org.eclipse.xtext.xbase.typesystem.internal.DefaultReentrantTypeResolver.resolve(DefaultReentrantTypeResolver.java:165)
	at org.eclipse.xtext.xbase.typesystem.internal.DefaultReentrantTypeResolver.reentrantResolve(DefaultReentrantTypeResolver.java:140)
	at org.eclipse.xtext.xbase.typesystem.internal.CompoundReentrantTypeResolver.reentrantResolve(CompoundReentrantTypeResolver.java:80)
	at org.eclipse.xtext.xbase.typesystem.internal.CachingBatchTypeResolver$LazyResolvedTypes.resolveTypes(CachingBatchTypeResolver.java:81)
	at org.eclipse.xtext.xbase.typesystem.internal.CachingBatchTypeResolver$2.process(CachingBatchTypeResolver.java:58)
	at org.eclipse.xtext.xbase.typesystem.internal.CachingBatchTypeResolver$2.process(CachingBatchTypeResolver.java:1)
	at org.eclipse.xtext.util.concurrent.IUnitOfWork$Void.exec(IUnitOfWork.java:38)
	at org.eclipse.xtext.util.OnChangeEvictingCache.execWithoutCacheClear(OnChangeEvictingCache.java:145)
	at org.eclipse.xtext.xbase.typesystem.internal.CachingBatchTypeResolver.doResolveTypes(CachingBatchTypeResolver.java:54)
	at org.eclipse.xtext.xbase.typesystem.internal.AbstractBatchTypeResolver.resolveTypes(AbstractBatchTypeResolver.java:70)
	at org.eclipse.xtext.xbase.resource.BatchLinkingService.resolveBatched(BatchLinkingService.java:72)
	at org.eclipse.xtext.xbase.resource.BatchLinkableResource.resolveLazyCrossReferences(BatchLinkableResource.java:166)
	at org.eclipse.xtext.EcoreUtil2.resolveLazyCrossReferences(EcoreUtil2.java:512)
	at org.eclipse.xtext.builder.standalone.StandaloneBuilder.launch(StandaloneBuilder.java:295)
	at edu.fudan.lang.edl.cli.EdlCompilerCli.compile(EdlCompilerCli.java:123)
	at edu.fudan.lang.edl.cli.EdlCompilerCli.execute(EdlCompilerCli.java:79)
	at edu.fudan.lang.edl.cli.EdlCompilerCli.main(EdlCompilerCli.java:41)
```

> 栈中 `EdlTypeComputer.java:177` 经 `javap -l` 核对，确属 `_computeTypes(EFindEntityExpression, ITypeComputationState)`，与 §5.2 的 Xtend 源码对应。

---

## 9. 修复复验（2026-11-12）

### 9.1 被验对象

| 项 | 值 |
|---|---|
| 编译器 jar | `/Users/zhangtiange/Projects/lang-edl-v5/lang-edl/cli/target/edl-compiler.jar`（2026-11-12 09:50 重新构建） |
| 源码改动 | `EdlTypeComputer.xtend`，+19 / −5，**工作树未提交** |
| 对照 | VS Code 扩展仍为 0.2.4（旧 jar），未参与本次复验 |

### 9.2 已落地的修复

`EFindEntityExpression` 分派补上了 proxy 守卫，并额外处理了 `idExpression` 为 null 与 `inferredInterfaceType` 为 null 两种退化情况：

```xtend
def dispatch computeTypes(EFindEntityExpression expression, ITypeComputationState state){
    if (expression.idExpression !== null) {
        state.withNonVoidExpectation.computeTypes(expression.idExpression)
    }
    if (expression.declaringType === null || expression.declaringType.eIsProxy) {
        state.acceptActualType(state.referenceOwner.newAnyTypeReference)
        return
    }
    val inferred = expression.declaringType.inferredInterfaceType
    if (inferred === null) {
        state.acceptActualType(state.referenceOwner.newAnyTypeReference)
    } else {
        state.acceptActualType(state.referenceOwner.toLightweightTypeReference(inferred))
    }
}
```

§6 建议 2 也已采纳：`acceptEntityType`（`ref-resolve` 的类型入口）同样加了 `entity === null || entity.eIsProxy` 守卫。

### 9.3 复验结果

用新 jar 重跑 §4 矩阵中的全部崩溃变体：

| 用例 | 修复前 | 修复后 |
|---|---|---|
| `v-noimpl`（自包含最小用例） | exit 3，崩溃，无解析错误 | **exit 1，零崩溃**，报出声明侧 line 8 与调用侧 line 17 / 21 |
| `v-min`（带 `implements Java接口`） | exit 3，崩溃 | **exit 1，零崩溃**，报出 line 10 / 19 / 23 |
| `v-real`（真实 `external-stub.edl` + `shared.edl`） | exit 3，崩溃 | **exit 1，零崩溃**，报出 line 67 / 80 / 113 |

关键改善：**调用侧的错误位置现在可见了**。修复前只有一条指向无关偏移的内部异常；修复后逐条报出真实行号，例如：

```
ERROR: no viable alternative at input 'find' (file:.../repro.edl line : 8 column : 12)   ← 声明侧
ERROR: no viable alternative at input 'find' (file:.../repro.edl line : 17 column : 20)  ← 调用侧
```

### 9.4 工程回归

rmb-edl 全量构建改用新 jar（`COMPILER=.../lang-edl-v5/lang-edl/cli/target/edl-compiler.jar ./build.sh`）：

- 退出码 0，`BUILD SUCCESS`
- **Tests run: 40, Failures: 0, Errors: 0, Skipped: 0**（CashAdvanceTest 10 / FundExecutionTest 8 / ExpenseAccountTest 3 / EmployeeReactorTest 6 / RbacQueryTest 7 / UserModuleTest 6）

无回归。

### 9.5 残留项（不阻塞）

1. **`getJvmElements` 仍对 proxy 抛 `IllegalArgumentException`**（`EdlJvmAssociatons.xtend:196-203`，本次未改）。两个已知调用方现在都有守卫，所以不再是活跃崩溃路径；但作为纵深防御，建议仍按 §6 建议 3 降级为返回空集合，避免将来新增调用方再次踩坑。
2. **关键字冲突提示未改善**：`find` 作操作名仍只报 `no viable alternative at input 'find'`，不说明它是保留字（§6 建议 4）。本次修复解决了「崩溃 + 吞错误」，可读性提示可作为后续增强。
3. **修复未提交**：改动仅在 lang-edl-v5 工作树，建议提交并同步到 VS Code 扩展制品，否则使用扩展内置 jar 的用户仍会命中旧行为。