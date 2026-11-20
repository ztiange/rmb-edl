# 现行 EDL 构造的实现与测试证据矩阵

日期：2026-11-19。基线：`lang-edl-v5@5b8dfc2107ee1b340b992e7dfe86f9d297ee2a0f`。

本次只读盘点，只修改本目录资料；没有修改语言、运行时、模型、测试或构建配置，也没有执行生成、编译或测试。**本文的所有“有测试”都指已检查测试源码及启用入口，不代表本轮运行通过。**

2026-11-20 补充：后续 [upgrade 专项评审](04-upgrade-review.md#2-基线与证据边界) 实际重跑了 rmb-edl 权限目录测试，并执行补丁控制流及事务属性探针；它们不改变本文初轮静态盘点的历史边界，也不代表多实例/回滚测试已经通过。

## 1. 读法与范围

### 实现状态与测试证据分别记录

| 实现状态 | 含义 |
|---|---|
| 有实现 | 找到当前生成器／运行时的具体消费路径；不等于无缺陷或所有组合都支持 |
| 部分／缺口 | 有实现路径，但某个分支、宿主或承诺未兑现；在该行注明边界 |
| 仅语法 | 文法可表达，但在所查当前实现中未见相应执行／生成消费路径 |
| 工具／历史入口 | 有工具性实现，但不属于当前 CLI 的业务生成链 |
| 待确认 | 现有证据不足，不能归为已实现，也不能宣称未实现 |

| 测试标记 | 证据含义 |
|---|---|
| P | 存在启用的解析／AST 测试，或被启用解析冒烟扫描的具体样本 |
| V | 存在语义校验／负例诊断断言 |
| G | 存在生成源码金样或生成内容断言；不等于执行 javac |
| J | 已接入生成后 Java 编译的测试链 |
| C | 已接入执行链，运行路径经过该构造，但没有针对该项语义的明确断言 |
| E | 已接入执行链，并有针对该行所述行为的断言；不代表覆盖其全部语义 |
| — | 在本轮列明的检索范围内未见相应专项证据；不表示历史上从未验证 |

这些标记不是简单等级。例如 V 验证的是拒绝错误输入，不能替代 E；J/C 也不能证明业务行为正确。表中会省略被更具体证据覆盖的普通语法出现，但不会把“同一文件里有 test-op”自动升级为 E。

“部分／缺口”中列出的分支问题来自源码及已有金样核对；除明确引用测试断言者外，均**尚未通过本轮执行复现**。未见消费路径也限定于当前所查主实现，不否认历史项目可能使用了手写扩展。

### 快速结论（代表项，细分边界以下表为准）

| 类别 | 代表项 |
|---|---|
| 仅语法，未见当前消费路径 | `constraint`、`lock`、集合 `ordered`、实体属性／集合 `transient`、service/test-case 的 `extends`、ref-binding 的 `on`、枚举描述、省略类型的 create |
| 有实现，但未见专项行为断言 | adaptor、indexed、cacheable、subset、lower/upper、DSL 的 avg/min/max/map、upgrade 版本／幂等语义；其中部分另有实现缺口或运行前提 |
| 有实现且存在启用的行为测试 | 基础实体创建与读回、服务／DAO、criteria 状态过滤、stat 分组求和、ref 身份／快照／实时解析、domain 状态迁移、流程决策与任务创建／完成；只覆盖表中写明的行为 |
| 已实现路径中另有分支缺口 | part 集合 initializer、datatype const／initializer、abstract 判定、criteria 继承／投影、HQL group 与 order 并用、process/task initializer、流程监听体、timer where 嵌入表达式 |

因此不能把现状概括为“都只实现了语法”，也不能说“有生成器就都验证过”。**部分核心路径已有真正的生成后执行测试，但修饰符、宿主组合及边界语义的证据明显不均衡。**

### 覆盖边界

- 以现行 [Edl.xtext][grammar] 的用户可用声明、修饰符及 EDL 专有表达式为清单，不把旧文档的“已验证”标签直接照抄。
- `features`、`constraints` 是 AST 容器名，不是两个并列用户功能；前者的属性、操作、状态机分别列项，后者对应 `constraint`。
- Xbase 继承的完整通用表达式语言不逐运算符重新审计；本表列出 EDL 覆盖的赋值、变量、参数及其专有表达式。文法分类节点和不可达遗留规则在覆盖说明中单列。
- 实现依据限现行主源码与运行时，不以 `spike/`、`eclipse-pde/` 或 `target/` 的副本替代。
- 测试依据包括现行 CLI、compiler-tests、运行时测试及示例工程启用的 AllTests。报销项目和历史交付目录未在本轮重新生成执行，不据其发布经历为当前构造补“通过”结论。

## 2. 测试入口与证据边界

| 入口 | 实际做什么 | 不能据此声称什么 |
|---|---|---|
| [EdlGrammarTest][grammar-test] | 最小构造解析与 AST 结构断言 | 示例里的业务行为已运行 |
| [EdlParseSmokeTest:23][parse-smoke] / [扫描规则:143][parse-scope] | 扫描仓库 `.edl`，排除构建输出和 diagnostics 负例，检查语法错误 | 所有构造均有样例；类型链接、生成或运行都正确 |
| [DiagnosticsGoldenTest:24][diagnostics-test] | 检查负例退出码和诊断金样 | 正例业务行为正确 |
| [GeneratedCodeGoldenTest:17][golden-test] | 遍历 generation fixtures，比对 Java 文本和零诊断 | 每份生成物都编译或运行过 |
| [GeneratedTestCasesRunTest:34][run-fixtures] | 显式接入 query-service（3个）、ref-contract（1个）、process-task（7个）test-op 的编译与执行 | 未列入的 entity-basic 也有执行验证；fixture 中每个构造都有专项断言 |
| [RefExampleEndToEndTest:54][ref-e2e] | 独立接入 ref-example 的生成、Java 编译和模型测试 | 所有 ref 类型组合与可变快照行为都覆盖 |
| [示例 AllTests:11][sample-suite] | 接入 MainProcessTest、SummaryAccountTest、RefContractTest | 任意额外 test-case 自动被执行 |
| [pf 查询测试][runtime-hql-tests] / [持久化 API 测试][runtime-persistence-tests] | 以手写 Java 直接验证运行时 HQL／持久化 API | 等价 EDL 语法、类型推断及生成链也被验证 |

旧 Xtend 测试仅作历史材料，不计入当前启用证据；示例 LoginTest 未被上述 AllTests 接入，edl.common 的 AllTests 当前为空。凡“文件里存在测试但入口未启用”，均不提升为 E。

注意：[示例构建:72][sample-build]在生成目录已存在时默认不重新生成，因此“已接入示例测试”也不代表标准增量构建一定验证了当前 `.edl`。本轮没有使用旧 `target/` 测试报告作为当前基线通过证据。

## 3. 文件结构、基础语法与工具构造

| 构造 | 实现状态与边界 | 已找到的测试证据 |
|---|---|---|
| `package` / 多 package / 全限定名 | 有实现；命名与包布局见 [命名器:25][naming] | P：多包结构断言 [Grammar:448][namespace-test]；G/J/C：跨包 ref-example |
| `import` / 包内名字与 JVM 类型引用 | 有实现；显式导入与局部作用域 [Scope:43][imports] | P：导入结构断言；G/J/C：query-service 的 JVM 类型和 ref-example 跨包导入；未见全部歧义规则的专项 E |
| `import static` / 通配导入、Xbase 通用表达式 | 复用 Xbase；[模块绑定:42](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/EdlRuntimeModule.xtend#L42)接入 EDL 类型计算、编译与作用域扩展；非 EDL 自定义业务构造 | 不把依赖库本身的能力当作本仓专项验证；执行模型只覆盖实际用到的写法 |
| 显式参数类型、返回类型、`var` / `val`、`=` / `:=` | 有文法覆盖并委托 Xbase 推断／编译，[Grammar:229][xbase-grammar] | P/G/J/C：现行 fixtures 含参数、变量和赋值；不声称全部 JVM 类型、泛型或表达式组合覆盖 |
| 关键字转义 `^`、`ValidID` 允许 `before` | 有实现：继承 ID 转义及 [ValidID:758][valid-id] | P：keyword-as-operation-name 语法负例；J/C：query-service 调用 `^create`；`before` 作为名字未见专项 E |
| `class-diagram` / 标题 / `include` | 工具／历史入口：核心能组装 PlantUML [RelationShip:104][diagram]，输出调用位于 Eclipse UI [Generator:19][diagram-ui]；未见当前 CLI 类图输出接入 | 未见当前 CLI 类图生成或输出行为测试 |
| `hide-properties` | 有工具实现：[TypeNode:167][diagram-options]消费该选项 | 未见专项输出测试 |
| `hide-operations` / `expand` | 仅语法：选项枚举存在，在所查类图渲染实现中未见消费 | 未见专项测试 |
| `CollectionOperator` 中的 `remove/add/delete` | 不可达遗留规则：其集合操作表达式入口已被注释，不是现行可用的独立集合 DSL，[Grammar:306][dead-collection] | 不纳入“已支持构造”；生成的集合管理 API 是另一回事 |

## 4. 实体、值类型与接口

| 构造 | 实现状态与边界 | 已找到的测试证据 |
|---|---|---|
| `entity` | 有实现；生成接口、实现、持久化映射与工厂 [Entity:69][entity-infer] | P/G/J/E：[查询测试:83][query-tests]断言创建后的字段与查询结果 |
| `abstract entity` | 部分／语义不一致：关键字控制 `MappedSuperclass`，Java abstract 与是否生成创建方法却由“存在无 body 的操作”判断 [Entity:170][entity-annotation] / [Entities:98][entity-abstract] | 存在解析、编译及使用路径；未见禁止实例化语义的专项 E |
| entity `extends` / `implements` | 有实现；父接口、父实现和附加接口均有生成路径 [Entity 继承生成][entity-infer] | P/G/J/C：ref-contract 的继承、示例工程的接口实现；未见各继承边界的专项 E |
| `datatype` / `implements` | 有实现；普通类及嵌入映射，implements 加入生成类 [Datatype:31][datatype-infer] | P/G：[entity-basic:7][entity-basic]；部分运行时值类型进入 J/C，未见值语义或 datatype implements 的专项 E |
| `enum` | 有实现；生成枚举项 [Enum:7][enum-infer] | P/G/J/E：[查询测试:83][query-tests]检查默认枚举值、变更后的过滤结果 |
| enum 整体 `desc(...)` / 枚举项描述 | 仅语法／AST：枚举生成器只消费项名，未见描述生成路径 [Enum:7][enum-infer] | P：[Grammar:140][value-parser]含枚举项描述的 AST 断言；未见输出／运行证据 |
| `interface` / interface `extends` | 有实现；生成 Java 接口与继承关系 [Interface:23][interface-infer] | P/G：entity-basic；运行时接口进入 J/C；未见继承契约的专项 E |
| `adaptable` | 有实现；生成适配构建服务 [Adaptor:119][adaptor-builder] | 旧 Xtend 测试有生成文字断言，但未计作当前启用证据；未见当前专项 E |
| `adaptor` | 有实现；接口适配、源对象字段及委托 [Adaptor:32][adaptor-infer] | P/G：[entity-basic][entity-basic]有适配器及 test-op，但该 fixture 不在执行名单，**不能记 E** |

## 5. 属性、关联与约束

| 构造 | 实现状态与边界 | 已找到的测试证据 |
|---|---|---|
| 普通属性 | 有实现；字段、getter/setter、映射 [Property:128][property-infer] | P/V/G/J/E：query-service 字段写入与查询读回；V 包含不可解析类型 |
| `readonly` | 有实现，但配置 `generateSetterForAllFields` 可覆盖 setter 抑制 [Property:56][property-interface] | P/G/J/C；未见不可变性／配置组合的专项 V/E |
| `required` | 有实现：进入创建／构造参数；**不是运行时非空约束** [必需属性收集][required-fields] | P/G/J/E：创建时传入 code 后读回；未见 null 拒绝 E；datatype 同名修饰符未见独立处理 |
| 属性初始化表达式 | 部分：普通 initializer 会生成；datatype 类型字段随后被 `.create()` 覆盖 [SimpleProperty:55][field-initializer] | P/G/J/E：默认枚举值；datatype initializer 被覆盖的分支未见 E |
| 实体／属性 `indexed` | 有实现：输出 Hibernate Search 注解 [实体注解][entity-annotation] / [属性注解][property-infer]；当前依赖栈中的实际效果待确认 | 未见索引建立、更新或搜索的专项 E |
| 普通实体属性／集合的 `transient` | 仅语法：当前属性及集合生成路径未消费该标记；**不包括 criteria 参数的 transient** | 未见实体字段不持久化的专项 E |
| 属性 annotations | 有实现：复制注解，并处理映射注解 [属性注解][property-infer] | 有 P/J 使用路径；未见注解效果的专项 E |
| 实体／集合 `cacheable` | 有条件实现：仅探测到特定旧缓存 provider 类时添加 READ_WRITE [Cache:20][cache-infer]；当前栈实际启用效果待确认 | 未见缓存命中／一致性的专项 E |
| 单值 `part` | 有实现：OneToOne 与 ALL 级联 [SimpleProperty:164][single-part] | 有 P/J 使用路径；未见创建／删除级联专项 E |
| 集合 `part` | 部分：创建、加入、删除及映射均有实现；无 domain 状态机时，带 initializer 的创建方法不执行 updater [Collection:182][part-collection] | P/G/J/C；[PurchaseImpl:113][part-golden]直接显示遗漏；未见该初始化分支或删除生命周期的 E |
| `belongs to` | 有实现：owner 进入构造参数并抑制普通 setter [Entities:45][required-fields] / [Property:56][property-interface] | P/G/J/C；未见 owner 不变性的专项 E |
| `opposite`：part / 普通关联 | 有实现：组合创建回填 owner，非 part 生成反向关系维护 [Collection:156][opposite-infer] | part 有 P/G/J/C；普通双向关联未见专项 E；entity-basic 中相关断言未启用执行 |
| 普通实体集合 / 基本值集合 | 有实现；分别生成关联映射和 ElementCollection 管理 API [Collection:244][collection-mapping] | 实体集合有 P/J/C；基本值集合未见专项 E；集合 getter 暴露底层可变集合，不能推导所有修改都会走生命周期方法 |
| 集合 `unique` | 有实现：选择 HashSet [Collection:42][collection-kind] | 未见重复元素语义的专项 E |
| 集合 `ordered` | 仅语法：标记未被消费；默认选用 ArrayList 不等于 ordered 修饰符实现 | 未见顺序语义的专项 E |
| `subset`：普通 / part | 部分：类型过滤迭代和 add/create 有实现；part 子集创建传 required 参数但未带 owner [Subset:42][subset-infer] | 未见当前专项 G/J/E；该组合的生成可编译性待确认 |
| `constraint` | **仅语法**：AST 存在，但实体推断只遍历 features，未见 constraint 校验／执行生成路径 [Entity:221][entity-features] | 未见针对该构造的执行测试；手写 assert 或其他验证器不是 constraint 的测试 |

## 6. 引用契约与跨来源装配

| 构造 | 实现状态与边界 | 已找到的测试证据 |
|---|---|---|
| `ref-contract` | 有实现：身份、来源、快照字段与嵌入映射 [Contract:39][ref-contract-infer]；允许 datatype 不等于递归证明它是不可变安全快照 | V：形状及使用限制；G/J/E：[RefContractTest:46][ref-tests]断言身份、来源、快照与按快照查询；equals/hashCode 未见专项 E |
| `ref-binding ... from ...` | 有实现；生成装配类及映射校验 [Binding:44][ref-binding-infer] / [Validator:119][ref-validator] | V：缺失、重复、未知字段映射；G/J/E：[ref-example:20][ref-example-tests]验证两个来源的装配 |
| 字段映射 / 多段属性路径 | 有实现；生成 getter 链及 setter [Binding:97][ref-mapping]；可变对象未复制，多段路径未生成中间 null 处理 | 单段映射有 V/G/J/E；路径／类型错误有 V；多段正例及可变值隔离未见专项 E |
| binding 中 `on ...` | **仅语法**：事件被保存到 AST，当前绑定生成器未消费它，也未生成自动刷新监听器 | 未见事件驱动刷新测试；不能用“存在 refresh 方法”代替该语义 |
| 生成的 `refresh` | 有实现：检查 target/source 非空、source 标识匹配后赋值 [Binding.refresh][ref-binding-infer] | G/J：方法生成；未见调用该方法的专项 E；重做 ref-build 的测试不是 refresh 测试 |
| `ref-build`：单来源 / 多来源 | 有实现；按实参静态类型查找绑定，不是运行时子类型分派 [Compiler:278][ref-compiler] | V/G/J/E：RefContractTest 与 ref-example 的身份／快照断言 |
| `ref-resolve`：单来源 | 有实现；按来源与身份回查对象 [Compiler:332][ref-resolve-compiler] | G/J/E：[RefContractTest:82][ref-live-tests]断言原快照 Alice、实时源 Bob，以及重建后新快照 |
| 多来源 resolve：公共实体祖先 / IModelObject 回退 | 有实现；类型计算与 source 分派 [TypeComputer:173][ref-types] | 公共实体祖先分支 G/J，未见专项 E；IModelObject 回退 G/J/E：[ref-example][ref-example-tests]断言解析后的 id，未覆盖每个来源 |
| `ref-resolve ... as ...` | 有实现；类型视角同时是运行时来源过滤 [resolve 编译分支][ref-resolve-compiler] | V/G/J/E：ref-example 正确来源读值，错误来源返回空的断言 |
| `ref-restore` | 有实现；重建身份／来源，并校验允许使用的宿主 [restore 编译分支][ref-compiler] | V/G/J/E：[RefContractTest:104][ref-restore-tests]断言 id/source；空快照内容和 upgrade 中正向恢复未见专项 E |

## 7. 服务、操作与成员宿主差异

| 构造 | 实现状态与边界 | 已找到的测试证据 |
|---|---|---|
| `service` / `implements` / `entity-dao` | 有实现：普通服务生成接口＋实现，implements 分支使用指定接口；DAO 特化实体类型 [Service][service-infer] / [DAO][dao-infer] | P/G/J/E：query-service 经服务与 DAO 得到查询／统计结果；implements 履约未见专项 E |
| service `extends` | **仅语法**：保存 superType，但生成器固定继承 IBaseService/BaseService，未消费声明的父服务 [Service][service-infer] | 未见父服务继承效果的专项 G/J/E；不能类推 entity extends |
| `op` / `override` / public、protected、private | 有实现：override 输出注解；public/默认进入接口，非 public 仅进入实现 [Operation][operation-infer] / [实现分派][operation-dispatch] | P/G/J/E：普通操作结果；可见性及 override 各宿主组合未见专项 E |
| 无 body 的 `op` | 部分：接口声明有路径，实现只生成带 body 的操作；宿主是否抽象不统一，entity 另有判断，service 等不能据此自动获得完整抽象实现 | P：接口声明；各宿主无 body 组合未见专项 E |
| `lock` | 仅语法：当前操作生成器未消费锁标记 [Operation][operation-infer] | 未见并发锁语义的专项 E |
| `static op` | 部分：方法 static 标记有实现；datatype 有直接实现路径，但接口侧仍统一置 abstract，带接口宿主组合的 javac 结果待确认 [Operation][operation-infer] / [接口分派][property-interface] | 运行时模型有使用；宿主差异未见专项 E |
| `inject` | 有实现，分两路：entity/process/task/criteria 生成 BeanFactory 查询 getter；service/DAO/test/upgrade/entity-events-listener/adaptor 等生成 Autowired 字段；datatype 字段不因此自动成为 Spring Bean [Inject][inject-infer] | P/G/J/E：service/DAO/test 的依赖实际参与断言；task getter G/J/C；datatype 自动注入效果待确认 |
| `const` | 部分：接口侧 public static final 有实现，实现侧分派为空；datatype 只走实现侧，故 const 字段被遗漏 [Const][const-infer] / [分派][operation-dispatch] | P 明确覆盖 datatype const；不能当作 G/J/E |
| `static` 字段 | 有实现：实现侧 public static，无初始化表达式语法 [Static][static-infer] | P；未见专项 E |

成员入口并不对称：entity/datatype/process 可声明 const 与 static 字段；service 只有 static 字段入口；DAO/test/upgrade/criteria/task 没有这两个字段入口。以上只描述当前文法，不推定所有宿主都应支持相同特性。

## 8. 条件对象、统计与 HQL

### 条件与统计声明

| 构造 | 实现状态与边界 | 已找到的测试证据 |
|---|---|---|
| `criteria` / `entity-criteria` / distinct / implements | 有实现；两个名称进入同一 AST，生成分页条件对象，distinct 进入 select/count，implements 接入接口 [Criteria][criteria-infer] | P/G/J/E：[查询测试][query-tests]按 status 过滤；distinct/implements 未见专项 E |
| criteria `extends` | 部分：Java 继承关系存在，但子类重写 from/body/fillParameter/order/distinct，未累加父实现，不能推定父条件与参数自然继承 | 未见继承查询语义的专项 E |
| `condition` / criteria 参数 `transient` | 有实现：依 `:属性` 非空动态拼条件，绑定时排除 transient 参数 [Criteria][criteria-infer] | status 条件 G/J/E；keyword/dateFrom 有 G/J 但未设置参数，不能记 LIKE／日期条件 E；transient 未见专项 E |
| criteria join/fetch/left/right / order | 有生成路径；输出连接修饰符与排序 [Criteria][criteria-infer] | order 在 query-service 仅 C，未断言顺序；连接修饰符未见专项 E |
| criteria select 构造器投影 | 部分：有参数校验与 select 生成；count 会拼成 `count(new …)`，运行时 uniqueResult 固定选实体而不是投影 [Criteria][criteria-infer] / [运行时][criteria-runtime] | 未见投影结果／计数专项 E |
| `stat-criteria` / group / 聚合 | 有实现：生成 Data 类与统计 criteria，拼装构造器投影 [Stat][stat-infer] | G/J/E：query-service 断言分组数、sum 值；其中 count(id) 只有 C，未断言 cnt；[业务套件][legacy-process-tests]另有 count(distinct) 结果断言 |
| stat `implements` / order | 部分：implements 加在 **Data 类**；仅有 group 时才追加 order，无分组时 order 被遗漏 [Stat][stat-infer] | 未见 implements 或排序的专项 E |

### `#[…]` 查询及其共用表达式

| 构造 | 实现状态与边界 | 已找到的测试证据 |
|---|---|---|
| from 实体 / 集合；join/fetch/left/right | 有生成路径；实体转实现类名，集合转属性路径，连接修饰符逐项输出；默认附加首个 from 别名的 `active=1` [HQL][hql-compiler] | 实体 from 有 P/G/J/E；集合来源、连接各分支未见专项 E |
| where / group by / order / limit | 部分：均有输出，但完整字符串把 order 放在 group 前；文法 group 最多两项，不应视作任意 SQL/HQL 的透传 [HQL][hql-compiler] | where 有 E；独立 DSL 的 group/order/limit 未见专项 E；API 分页测试不是 DSL limit 测试 |
| select alias / distinct / `{new …}` | 有生成路径；缺省选择 from 别名，支持 distinct 与构造器参数校验 [HQL][hql-compiler] / [构造器校验][select-validator] | 缺省选择 E；显式 alias 有 J 使用路径；distinct/new 未见专项 E |
| count 属性／别名／`*`／distinct | 有实现，推断 Long；文法不接受 `count(distinct *)` [HQL][hql-compiler] / [类型推断][hql-types] | [业务测试][summary-tests]的 `count(e)` 有结果断言；stat count(distinct) 有 E；query-service 的 cnt 仅 C；星号未见专项 E |
| sum / `+ - * /` 算术 | 部分：有输出；文法缺少分层算术优先级和算术括号，类型只取左操作数，sum 类型映射有限 [HQL][hql-compiler] / [类型推断][hql-types] | 普通 Double sum 有 E；算术 sum 有 P/J 用法，未见结果专项 E |
| avg / min、max / map | 有生成路径；avg→Double，min/max→属性类型，map 有独立 createMapQuery 分支 [HQL][hql-compiler] / [查询编译][query-compiler] | 未见 DSL 专项 E；[运行时 Java 测试][runtime-hql-tests]的 map 断言只验证 API/HQL，不是 EDL map 编译链 |
| lower / upper | 部分：函数输出存在，但只接受实体属性引用，结果类型沿用参数类型，未见强制 String 检查 [HQL 类型][hql-types] | 未见当前专项 E |
| and / or / not / 布尔括号 | 有实现但有语法边界：and 高于 or；not 只接 comparison，不能直接写 `not (条件组)` [文法][grammar] / [条件编译][hql-conditions] | 组合表达式有 J 用法；优先级、not、括号未见专项 E |
| 比较 / between / like | 部分：生成与类型检查有实现，LIKE 检查只验证两端相容，未真正限定 String [条件编译][hql-conditions] / [校验][hql-validator] | `=` 有 E，`<>` 有业务套件 E；类型不匹配有 [V][hql-diagnostic]；between/LIKE 未见 DSL 专项 E |
| in 列表 / 参数 / 子查询 | 有实现：三分支生成并检查元素类型 [条件编译][hql-conditions] / [校验][hql-validator] | 未见三种分支的专项 E |
| is null / is empty / member of / 对应 not | 有实现：生成谓词，member 检查集合和两端类型 [条件编译][hql-conditions] / [校验][hql-validator] | 未见专项 E |
| `:param` / `{expr}` | 部分：criteria 有属性参数绑定；独立查询只遍历 where 准备／绑定嵌入表达式，未覆盖 select new 等位置；criteria 也未普遍绑定嵌入表达式 [查询编译][query-compiler] | where `{code}` 和 criteria `:status` 有 G/J/E；其他位置未见专项 E |
| self / alias / id | 有实现：self→this，别名保留，id→id/Long [条件编译][hql-conditions] / [类型推断][hql-types] | 现有过滤和快照查询经过这些路径；不等于所有引用组合均有专项 E |
| 数字 / 字符串 / 布尔 / 枚举字面量 | 部分：有输出，但字符串缺少 HQL 单引号转义，嵌入 Java 字符串亦未见统一转义处理 [字面量编译][hql-literals] | 字符串条件有业务 E，数字类型不匹配有 V；转义、各数值类型、布尔／枚举字面量未见专项 E |

## 9. 创建、查找、删除、升级与测试声明

| 构造 | 实现状态与边界 | 已找到的测试证据 |
|---|---|---|
| 显式类型 `create` | 有实现；根据 entity/process/task 分派 [创建编译][create-compiler] | P/G/J/E：query-service 实体创建与 process-task 空参流程／带目标任务创建 |
| 省略类型的 `create` | **仅语法**：类型计算退 any，生成阶段在 declaringType 为空时返回，未见上下文类型推断路径 [创建编译][create-compiler] | 未见专项 E |
| entity create initializer | 有实现：持久化创建后调用 initializer，再按需要 start [Entity 工厂][entity-create] | J/E：[RefContractTest][ref-tests]检查初始化后的身份／字段；不等于所有创建时事件顺序已覆盖 |
| process / task create initializer | 部分：process 只输出 `.create(factory)`，参数和 initializer 未传给创建方法；task initializer 调用的 `create…Impl` 工厂没有对应生成路径 [创建编译][create-compiler] / [Task 工厂][task-create] | 普通创建 G/J/E；这两个 initializer 分支未见专项 E |
| `find` | 有实现：ObjectFactory.get [表达式编译][persistence-compiler] | P/J；未见 DSL 查得结果的专项 E |
| `findby` / `findby …()` | 有实现：创建条件对象 [表达式编译][persistence-compiler] | 两种写法均有 G/J/E：状态过滤与统计 |
| `delete` / `deactive` | 有实现：分别调用 delete / logicDelete [表达式编译][persistence-compiler] | delete 在 query-service 有 G/J，但 archive 未调用；[运行时 API 测试][runtime-persistence-tests]区分删除与失活，不是 DSL 两分支的 E |
| `upgrade` / from、to、update、inject | 有实现：版本／已执行检查、update 执行记录及可选版本推进 [Upgrader][upgrade-infer]；执行规划、历史身份与事务边界缺陷见 [后续专项评审](04-upgrade-review.md) | 初轮：P；业务升级模型进入 J 路径；版本门禁、幂等、执行顺序未见专项 E。2026-11-20：应用目录测试 4 项通过，另有临时补丁/事务属性探针；不是通用迁移机制全量验收 |
| `test-case` / `test-op` / annotations | 有实现：固定 BaseTest 与 Spring context，test-op 生成 JUnit4 Test，并复制显式注解 [TestCase][test-infer] / [Operation][operation-infer] | P/G/J；[执行器][test-runner]确实发现测试类并检查执行数／失败数；自定义 annotations 效果未见专项 E |
| test-case `extends` | **仅语法**：父 test-case 未进入生成继承关系 [TestCase][test-infer] | 未见继承测试行为的专项 E |

## 10. 状态机、事件、定时与批处理

| 构造 | 实现状态与边界 | 已找到的测试证据 |
|---|---|---|
| `behavior` / `domain-behavior` | 有实现：共用状态机生成；仅 domain-behavior 在实体 create 后自动 start [状态机][state-infer] / [实体工厂][entity-create] | domain 有 P/G/J/E：[生命周期测试][lifecycle-tests]检查初态、动作结果与迁移；普通 behavior 未见专项 E |
| `state` / `start` | 有实现：枚举、状态字段及查询方法；start 仅接受未初始化状态；带 init 创建顺序为持久化→init→自动 start [状态机][state-infer] | 初态有 E；重复 start 拒绝、init/start 顺序未见专项断言 |
| 状态机 `signal` / `input` / 参数、返回值 | 有实现：合法状态检查→before→动作体→日志/on→返回结果 [动作生成][state-action-infer] | 参数与动作 G/J/E：生命周期测试；返回值有业务套件 J/E；事件先后顺序未见专项 E |
| `on` 多状态 | 有实现：生成 OR 状态守卫 [动作生成][state-action-infer] | 有 J/C 用法；“两来源均允许、其他状态拒绝”未见专项断言 |
| `next state` / `next state -` | 有实现：前者赋新状态，后者不生成赋值 [状态表达式][state-expression] | 普通迁移 G/J/E；保持态有 P，未见专项 E |
| `with-event-publish` | 有实现路径，当前运行兼容待确认：事件类、内部发布、事务监听、Stream 与客户端分发均有消费者 [发布生成][stream-infer] | P：标志断言；未见专项 G/J/E，不能判为仅语法 |
| 实体 `signal` | 有实现：生成事件接口与 fire/before-fire；须显式触发，不是自动实体动作 [实体事件][entity-events] | J/E：[库存测试][stock-tests]通过显式信号产生告警任务；不能外推所有信号均自动发布 |
| `entity-events-listener`：on/before、inject、op | 有实现：调用处理函数，before 映射前缀方法，同步分发 [Listener][listener-infer] | on/before 有 P；on 业务效果有 J/E：[业务套件][summary-tests]；before 和 listener-op 未见专项 E |
| 实体生命周期 created/deleted/updated/started | 部分：基接口及显式 fire 存在，start 发 started；普通 CRUD 未见自动接到这些 EDL 事件的桥，生命周期 before 无对应基接口 [生命周期接口][lifecycle-interface] / [分发器][lifecycle-manager] | started 监听有 J/C；CRUD 自动发布、生命周期 before、事件顺序未见专项 E；特定 DAO 显式 fireCreated 不等于所有 CRUD 自动桥接 |
| `process-events-listener`：on/before、inject、op | **部分／缺口**：只生成父类、接口及 Service 注解，未调用已有的监听体消费函数，也未接 inject/op；该消费函数本身亦未处理 before [Listener][listener-infer] | 流程事件接口 G/J，触发路径 C；DSL 监听体未见专项 E |
| 流程事件管理器 | 有实现但有额外调用：每次分发指定事件后都会再调 tokenCreated [Process 事件][process-events] | G/J/C；未见对事件种类／次数的专项 E |
| timer `cron` | 有实现：被 input 引用的 timer 才生成服务与 Scheduled，受 enabletimer profile 控制 [Timer][timer-infer] | P 解析 cron；该 parser 样例未把 timer 用作 input，不能当作调度生成／执行证据；未见调度 E |
| timer `on batch` / `priority` | 有实现：按 batch 分组，在同一 timer service 内排序，不是跨 participant 全局排序 [Timer][timer-infer] | on batch 有 P/G/J；priority 未见专项 E；fixture 未运行 timer，不能记 C |
| timer `where` | **部分／缺口**：状态过滤与部分变量绑定存在，嵌入表达式未完整绑定；[当前金样][timer-golden]含 `((this.dueAt) < (:))` | G/J 只锁定字符串且 Java 可编译，**不能证明 HQL 可执行**；过滤未见 E，timer 未被执行 |
| `batch` | 有实现：生成定时入口，运行时遍历参与者并开事务执行 [Batch 生成][batch-infer] / [运行时][batch-runtime] | P/G/J；调度、事务边界及参与者执行未见专项 E/C |

## 11. 流程节点与流程表达式

| 构造 | 实现状态与边界 | 已找到的测试证据 |
|---|---|---|
| `process` / `implements` / create | 部分：接口继承、实现和代理有路径；create 仅收 factory，不自动 start；表达式参数/init 未传入创建 [Process][process-infer] / [创建编译][create-compiler] | 普通 create→显式 start 有 G/J/E：[流程测试][process-tests]；implements 和参数/init 创建未见专项 E |
| process 宿主字段 | 部分：普通／集合／关联、inject、const/static、op 走共享属性生成；required 不形成创建参数；subset 作用域强转 Entity，状态机 Feature 未接专门生成 [成员生成][process-members] / [作用域][subset-scope] | 普通字段 G/J/E；其他修饰符与上述组合缺口未见专项 E |
| `actor` / `by system` | 部分：actor 返回 Party，人工节点注册待办；system 自动调用无参 action/decision；fork actor 未消费 [流程调度][process-dispatch] | actor 待办 G/J/E：[桥接测试][process-task-tests]检查待办创建／完成；by system 未见专项 E |
| `activity` / `start` / `end` | 部分：活动枚举、启动 token、结束清理有路径；start 直达 end 存在 nodeDef 解引用缺口 [Process][process-infer] / [运行时][workflow-runtime] | 常规启动→决策→结束 P/G/J/E；直接 start→end 未见专项 E |
| `decision` / `initializer` / `branch` | 有实现：initializer 落为 decision 方法，branch 有参数与 token 校验；人工 start/forward 不自动执行 initializer [决策生成][decision-infer] | P/G/J/E：agree/reject 分支结果；非空 initializer 的执行时机未见专项 E |
| `action` | 有实现：动作体、token 校验、systemExecute、活动记录及消息方法 [动作节点][process-action] | 未见当前专项 E |
| `fork … join` 节点 | 部分：生成 prepareFork→分叉体→tokenForked，运行时维护栈／计数；fork 接口无参、实现可带参，自动调用仍无参；actor 未消费 [Fork][fork-infer] / [节点接口][fork-interface] / [运行时][workflow-fork] | 未见专项 E；**不能沿用旧标签将整个 fork/join 判为仅语法** |
| `join` 表达式 | 有实现：消耗 token，归零汇合，有 actor 时经 ProcessManager.registTask 注册待办 [流程表达式][flow-compiler] / [运行时][workflow-fork] | 未见专项 E；不是旧 Token.registTask 路径 |
| `select` 表达式 | 部分：生成所属 decision 的 branch 调用，但固定无参，未承接带参数 branch [select 编译][select-compiler] | 未见专项 E |
| `forward` | 部分：普通迁移发 enter/finish 并注册待办；fork 路径未发 enter，join 也未补同等事件 [流程表达式][flow-compiler] | 普通 forward 有 P/G/J/E；分叉／汇合路径的事件一致性未见专项 E |
| log / info / task-message | 部分：action/decision 消息有生成及调用；fork 消费 log，但未消费 info body [动作节点][process-action] / [决策][decision-infer] / [Fork][fork-infer] | log/task-message 有 J/C；消息内容、info-message 未见专项 E |

## 12. 任务构造

| 构造 | 实现状态与边界 | 已找到的测试证据 |
|---|---|---|
| `task-entity` / target / 字段、inject | 有实现：任务扩展、目标关联、proxy、映射字段；扩展通过 BeanFactory 取依赖，generator 使用 Spring 注入 [Task][task-infer] | P/G/J/E：[自动创建测试][task-start-tests]检查 target／字段；注入随路径经过 |
| task-name / task-description | 有实现：生成扩展方法 [任务描述][task-description-infer] | G/J/E：名称与描述内容断言 |
| task-owner / task-due-date | 有实现：自动 generator 中使用 [任务生成器][task-generator] | owner 为 C；due-date 虽有相等断言，但自动创建样例两侧均 null，不能证明非空日期传递；手工 DAO 传日期不是自动 due-date 表达式的专项 E |
| `task-start on` | 有实现：建扩展→加入 owner→DAO 建任务并启动→回调 [任务生成器][task-generator] / [任务 DAO][task-runtime] | G/J/E：任务数、target、回调字段、processing、startTime；顺序未独立断言 |
| `task-finish on` | 有实现：按目标找 active 扩展，先 finish 任务再回调 [任务生成器][task-generator] | G/J/E：[自动完成测试][task-finish-tests]检查回调字段、finished、finishTime；顺序未独立断言 |
| `task-finish name(...)` | 有实现：先用户体，再 finish 任务 [手动完成生成][task-description-infer] | G/J/E：[手动完成测试][task-manual-tests]检查用户体效果及任务完成状态／时间 |
| 手工创建／完成与 trailing init | 部分：plain create 只建扩展，需显式 owner＋DAO 建任务；带 init 调用的专名工厂未生成 [Task 工厂][task-create] / [创建编译][create-compiler] | plain create→DAO 有 G/J/E：[手工创建测试][task-create-tests]；trailing init 未见专项 E |
| task 成员／事件校验 | 有实现：成员唯一性、自动 start 所需 owner/due-date、事件参数与手动完成名称检查 [TaskValidator][task-validator] | V：[7 条诊断金样][task-diagnostics]覆盖重复 name/due-date、缺 owner/due-date、参数数量、保留名称；不能外推所有重复成员及参数类型错误均已专项验证 |

## 13. 本轮完成项与保留边界

- 已按文法声明、修饰符、宿主差异及 EDL 专有表达式建立分组；以下规则对照覆盖 142 条未注释规则。规则名覆盖不等于任意构造组合均已验证。
- 对核心 E 标记核对了断言内容及现行执行入口；不能把空值相等、仅调用路径或未启用的 test-op 当作目标语义的充分证据。
- 已将仅语法、实现分支缺口、已有运行路径但缺专项断言分别列明；这份盘点不裁决兼容策略，也不批准修复任何一项。
- **本轮生成／编译／测试：全部未运行。** 没有当前基线的通过或失败结论；下一阶段若补证，应另记录实际命令、输入版本与结果，不覆盖本轮“静态盘点”的历史性质。

## 文法覆盖对照

以下对照覆盖现行文法的 142 条未注释规则，并已通过规则名对照检查；这不是 142 项独立业务功能。各规则的用户写法及测试边界归入相应构造表，不把内部 AST 分类节点计成独立业务能力，也不展开继承自 Xbase 的整套文法。

| 归组 | Edl.xtext 中的规则名 |
|---|---|
| 文件与文法分类 | `DomainModel`、`PackageDeclaration`、`Type`、`MappedType`、`InterfacedType`、`StructuredType`、`PersistenceType`、`Feature`、`Property`、`MappedProperty` |
| 实体与值类型 | `Entity`、`DataType`、`Enum`、`EnumLiteral`、`SimpleProperty`、`CollectionProperty`、`SubsetProperty`、`Constraint` |
| 接口与引用 | `EntityInterface`、`EntityAdaptor`、`RefContract`、`RefBinding`、`RefSource`、`RefFieldMapping`、`RefPath`、`ERefBuildCall`、`ERefResolveCall`、`RefResolveExpression`、`ERefRestoreCall` |
| 操作与服务 | `Operation`、`Visiabilty`、`InjectedServiceProperty`、`ConstProperty`、`StaticProperty`、`Service`、`EntityDAO` |
| 状态与事件 | `EntitySignal`、`EventsListener`、`OnEntityEventDef`、`SMStateMachine`、`SMMember`、`SMStateDef`、`SMBaseSignalDef`、`SMSignalDef`、`SMStartActionDef`、`SMActionDef`、`SMStateRef`、`SMOnStateDef`、`SMNextState` |
| 定时批处理 | `BatchService`、`SMTimerDef`、`SMTimerConditionBlock` |
| 流程 | `ProcessType`、`ProcessMember`、`ActivityNode`、`ParameteredActivityNode`、`NodeDef`、`NodeRef`、`StartNode`、`DecisionNode`、`DecisionBranch`、`ForkNode`、`ActionNode`、`ActorDef`、`ActorRef`、`ParameterList`、`BPJoinCall`、`BPForwardCall`、`BPSelectCall` |
| 任务 | `TaskEntity`、`TaskEntityMember`、`TaskStateTrigger`、`TaskManualFinish` |
| 条件与统计 | `Criteria`、`CriteriaCondition`、`CriteriaOrderBy`、`HQLStatCriteria`、`HQLStatGroupBy`、`HQLStatAggrFunctionRef` |
| HQL 查询骨架 | `HQLSelectStatement`、`HQLAlias`、`HQLFromAlias`、`HQLJoinType`、`HQLJoinAlias`、`HQLWhere`、`HQLGroupBy`、`HQLOrderBy`、`HQLOrderByItem`、`HQLLimit`、`HQLObjectBuilder`、`HQLSelectObject`、`HQLSelectAlias`、`HQLSelectNewObject` |
| HQL 条件与操作数 | `HQLConditionExpression`、`HQLAndExpression`、`HQLFactorExpression`、`HQLSingleBooleanValuedExpression`、`HQLParenthesisExpression`、`HQLSimpleRelationOperator`、`HQLComparisonExpression`、`HQLPrimaryExpression`、`HQLInnerPropertyReference`、`HQLInnerExpressionDefinition`、`HQLEntityPropertyReference`、`HQLEntityPropertyReferenceTail` |
| HQL 聚合与函数 | `HQLArithAtom`、`HQLArithExpression`、`HQLFunction`、`HQLFunctionCall`、`HQLAggrFunction`、`HQLAggrAVGFunction`、`HQLAggrCountFunction`、`AggrMinMax`、`HQLAggrMinMaxFunction`、`HQLAggrSumFunction`、`HQLAggrMapFunction`、`HQLAggrMapFunctionAlias`、`HQLAggrMapFunctionItem` |
| HQL 字面量 | `HQLLiteral`、`HQLIntLiteral`、`HQLBooleanLiteral`、`HQLEnumLiteral`、`HQLStringLiteral` |
| 创建查询删除表达式 | `ECreateCall`、`ECriteriaCall`、`EFindEntityExpression`、`DeleteOperator`、`EDeleteCall` |
| 升级与测试 | `Upgrade`、`UpdateItem`、`TestCase`、`TestOperation` |
| Xbase 覆盖与标识符 | `FullJvmFormalParameter`、`OpSingleAssign`、`XVariableDeclaration`、`XPrimaryExpression`、`ValidID` |
| 类图 | `Diagram`、`ClassDiagram`、`ClassDiagramTypeImportOption`、`ClassDiagramTypeImport` |
| 不可达遗留枚举 | `CollectionOperator`；使用它的表达式文法已注释 |

`HQLBetweenExpression` 等通过文法内 action 建立的 AST 子类型，不是额外顶层规则；其功能已在条件构造范围内。注释中的旧规则不作为现行可用语法。

## 证据索引

[grammar]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/Edl.xtext#L1
[grammar-test]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/cli/src/test/java/edu/fudan/lang/edl/cli/parser/EdlGrammarTest.java#L62
[parse-smoke]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/cli/src/test/java/edu/fudan/lang/edl/cli/parser/EdlParseSmokeTest.java#L23
[parse-scope]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/cli/src/test/java/edu/fudan/lang/edl/cli/parser/EdlTestModels.java#L143
[diagnostics-test]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/java/edu/fudan/lang/edl/compiler/tests/DiagnosticsGoldenTest.java#L24
[golden-test]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/java/edu/fudan/lang/edl/compiler/tests/GeneratedCodeGoldenTest.java#L17
[run-fixtures]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/java/edu/fudan/lang/edl/compiler/tests/GeneratedTestCasesRunTest.java#L34
[ref-e2e]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/java/edu/fudan/lang/edl/compiler/tests/RefExampleEndToEndTest.java#L54
[sample-suite]: file:///Users/zhangtiange/Projects/lang-edl-v5/test/src/test/java/lovelystove/domain/AllTests.java#L11
[sample-build]: file:///Users/zhangtiange/Projects/lang-edl-v5/test/build.sh#L72
[naming]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/naming/EdlQualifiedNameProvider.xtend#L25
[namespace-test]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/cli/src/test/java/edu/fudan/lang/edl/cli/parser/EdlGrammarTest.java#L448
[imports]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/scoping/EdlImportSectionNamespaceScopeProvider.xtend#L43
[xbase-grammar]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/Edl.xtext#L229
[valid-id]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/Edl.xtext#L758
[diagram]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/diagram/RelationShip.xtend#L104
[diagram-ui]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl.ui/src/edu/fudan/lang/edl/ui/diagram/EdlClassDiagramGenerator.xtend#L19
[diagram-options]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/diagram/RelationShip.xtend#L167
[dead-collection]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/Edl.xtext#L306
[entity-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EntityInferrer.xtend#L69
[entity-annotation]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EntityInferrer.xtend#L170
[entity-abstract]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/extensions/Entities.xtend#L98
[entity-features]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EntityInferrer.xtend#L221
[datatype-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/DataTypeInferer.xtend#L31
[enum-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EnumInferer.xtend#L7
[value-parser]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/cli/src/test/java/edu/fudan/lang/edl/cli/parser/EdlGrammarTest.java#L140
[interface-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EntityInterfaceInferer.xtend#L23
[adaptor-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EntityAdaptorInferrer.xtend#L32
[adaptor-builder]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EntityAdaptorInferrer.xtend#L119
[entity-basic]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/fixtures/generation/entity-basic/model/entity-basic.edl#L7
[query-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/fixtures/generation/query-service/model/query-service.edl#L83
[property-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/PropertyInferer.xtend#L128
[property-interface]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/PropertyInferer.xtend#L56
[required-fields]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/extensions/Entities.xtend#L45
[field-initializer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/SimplePropertyInferer.xtend#L55
[cache-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/CacheableInferrer.xtend#L20
[single-part]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/SimplePropertyInferer.xtend#L164
[part-collection]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/CollectionPropertyInferer.xtend#L182
[part-golden]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/golden/generation/entity-basic/demo/basic/impl/PurchaseImpl.java#L113
[opposite-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/CollectionPropertyInferer.xtend#L156
[collection-mapping]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/CollectionPropertyInferer.xtend#L244
[collection-kind]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/CollectionPropertyInferer.xtend#L42
[subset-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/SubsetPropertyInferer.xtend#L42
[ref-contract-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/RefContractInferrer.xtend#L39
[ref-binding-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/RefBindingInferrer.xtend#L44
[ref-validator]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/validation/RefValidator.xtend#L119
[ref-mapping]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/RefBindingInferrer.xtend#L97
[ref-compiler]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/compiler/EdlJvmCompiler.xtend#L278
[ref-resolve-compiler]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/compiler/EdlJvmCompiler.xtend#L332
[ref-types]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/typesystem/EdlTypeComputer.xtend#L173
[ref-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/test/src/model/_test/refContract.edl#L46
[ref-live-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/test/src/model/_test/refContract.edl#L82
[ref-restore-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/test/src/model/_test/refContract.edl#L104
[ref-example-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/fixtures/generation/ref-example/model/09-ref-test.edl#L20
[service-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/ServiceInferer.xtend#L26
[dao-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EntityDAOInferer.xtend#L25
[operation-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/OperationInferer.xtend#L15
[operation-dispatch]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/PropertyInferer.xtend#L171
[inject-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/InjectedServicePropertyInferer.xtend#L22
[const-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/ConstPropertyInferer.xtend#L14
[static-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/StaticPropertyInferer.xtend#L12
[criteria-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/CriteriaInferer.xtend#L64
[criteria-runtime]: file:///Users/zhangtiange/Projects/lang-edl-v5/edl-runtime/pf/src/main/java/edu/fudan/mylang/pf/query/HQLBasedPagedQueryCriteria.java#L25
[stat-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/StatCriteriaInferrer.xtend#L33
[summary-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/test/src/model/_test/summaryAccount.edl#L61
[legacy-process-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/test/src/model/_test/processtest.edl#L144
[hql-compiler]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/compiler/HQLCompiler.xtend#L59
[hql-conditions]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/compiler/HQLCompiler.xtend#L172
[hql-literals]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/compiler/HQLCompiler.xtend#L261
[hql-types]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/extensions/HQLExpressions.xtend#L80
[hql-validator]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/validation/HQLExpressionValidator.xtend#L34
[select-validator]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/validation/CheckSelectNewObjectArguments.java#L27
[hql-diagnostic]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/fixtures/diagnostics/hql-type-mismatch/expected.diagnostics#L1
[query-compiler]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/compiler/EdlJvmCompiler.xtend#L89
[create-compiler]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/compiler/EdlJvmCompiler.xtend#L143
[entity-create]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EntityInferrer.xtend#L249
[task-create]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/TaskEntityInferrer.xtend#L348
[persistence-compiler]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/compiler/EdlJvmCompiler.xtend#L196
[upgrade-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/UpgraderInferer.xtend#L28
[test-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/TestCaseInferer.xtend#L25
[test-runner]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/java/edu/fudan/lang/edl/compiler/tests/GeneratedTestRunner.java#L81
[runtime-hql-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/edl-runtime/pf/src/test/java/edu/fudan/mylang/pf/entity/HQLCriteriaCharacterizationTest.java#L93
[runtime-persistence-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/edl-runtime/pf/src/test/java/edu/fudan/mylang/pf/entity/PersistenceApiCharacterizationTest.java#L31
[state-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/StateMachineInferrer.xtend#L312
[state-action-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/StateMachineInferrer.xtend#L414
[state-expression]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/compiler/EdlJvmCompiler.xtend#L221
[stream-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EntityInferrer.xtend#L529
[entity-events]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EntityInferrer.xtend#L406
[listener-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EntityEventsListenerInferrer.xtend#L31
[lifecycle-interface]: file:///Users/zhangtiange/Projects/lang-edl-v5/edl-runtime/pf/src/main/java/edu/fudan/mylang/pf/event/IEntityEventsListner.java#L5
[lifecycle-manager]: file:///Users/zhangtiange/Projects/lang-edl-v5/edl-runtime/pf/src/main/java/edu/fudan/mylang/pf/event/EntityEventsManager.java#L15
[timer-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/StateMachineInferrer.xtend#L66
[timer-golden]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/golden/generation/process-task/demo/workflow/impl/ClaimTimerServiceImpl.java#L25
[batch-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/BatchInferrer.xtend#L17
[batch-runtime]: file:///Users/zhangtiange/Projects/lang-edl-v5/edl-runtime/pf/src/main/java/edu/fudan/mylang/pf/BatchService.java#L10
[process-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/ProcessInferer.xtend#L61
[process-members]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/ProcessInferer.xtend#L468
[process-dispatch]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/ProcessInferer.xtend#L492
[process-events]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/ProcessInferer.xtend#L574
[process-action]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/ProcessInferer.xtend#L193
[decision-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/ProcessInferer.xtend#L246
[fork-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/ProcessInferer.xtend#L331
[fork-interface]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/ProcessInferer.xtend#L462
[subset-scope]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/scoping/EdlScopeProvider.xtend#L256
[workflow-runtime]: file:///Users/zhangtiange/Projects/lang-edl-v5/edl-runtime/edldomain/src/main/model/process/workflow.edl#L93
[workflow-fork]: file:///Users/zhangtiange/Projects/lang-edl-v5/edl-runtime/edldomain/src/main/model/process/workflow.edl#L212
[flow-compiler]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/compiler/EdlJvmCompiler.xtend#L455
[select-compiler]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/compiler/EdlJvmCompiler.xtend#L519
[task-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/TaskEntityInferrer.xtend#L54
[task-description-infer]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/TaskEntityInferrer.xtend#L160
[task-generator]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/TaskEntityInferrer.xtend#L239
[task-runtime]: file:///Users/zhangtiange/Projects/lang-edl-v5/edl-runtime/edldomain/src/main/model/tsktask.edl#L245
[task-validator]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/validation/TaskEntityValidator.xtend#L42
[task-diagnostics]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/fixtures/diagnostics/task-entity-rules/expected.diagnostics#L1
[lifecycle-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/fixtures/generation/process-task/model/process-task.edl#L121
[process-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/fixtures/generation/process-task/model/process-task.edl#L131
[process-task-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/fixtures/generation/process-task/model/process-task.edl#L182
[task-start-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/fixtures/generation/process-task/model/process-task.edl#L141
[task-finish-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/fixtures/generation/process-task/model/process-task.edl#L168
[task-manual-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/fixtures/generation/process-task/model/process-task.edl#L157
[task-create-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/fixtures/generation/process-task/model/process-task.edl#L221
[stock-tests]: file:///Users/zhangtiange/Projects/lang-edl-v5/test/src/model/_test/processtest.edl#L155
