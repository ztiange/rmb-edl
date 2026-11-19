# EDL 面向 AI 协作的初轮评审

日期：2026-11-19。状态：只读初审；以下方向均待讨论，不是实现决议。

后续安排：用户要求先盘点现有构造，不立即讨论或修改语言。逐构造的实现与测试证据见 [状态矩阵](03-construct-status.md)；本文是问题导向初审，不能替代完整能力清单，也不表示缺少测试的构造均未实现。

## 评审范围与证据边界

- 现行源码：[lang-edl-v5](file:///Users/zhangtiange/Projects/lang-edl-v5)，基线 `5b8dfc2107ee1b340b992e7dfe86f9d297ee2a0f`；读取时工作树干净。该仓库当前 README 标明运行时为 5.0.0。
- 业务语料：[edl-repo](file:///Users/zhangtiange/Projects/edl-repo)，用于理解已经交付过的构造组合，不据此推断当前版本行为。
- 本资料所在报销仓库基线为 `ab2e88735ce9a3c0d998b72b0aac4b89cf484028`；本轮没有改动报销模型。
- 证据来自现行文法、生成器、运行时、构建入口、测试代码与入库金样。没有构建、执行测试或实测 AI 生成成功率；金样是已保存的预期源码，不等同于本次生成或执行结果。
- 本轮不是全语言穷尽审计。区分确定的源码行为、尚待运行复现的影响，以及需要另行确认的设计取舍。

## 应保留的基础

1. **业务结构已经进入语言。** [手术运送任务:35](file:///Users/zhangtiange/Projects/edl-repo/modelgroup__fudanmed.operationroom/operationRoom.domain/src/model/operation/ODDeliverTask.edl#L35)用状态机表达动作的合法阶段；[合同审批:34](file:///Users/zhangtiange/Projects/edl-repo/decent_ep__DTContract/dtcontractclient-domain/src/model/core/contract/process/ContractProcess.edl#L34)用流程构造表达角色和审批分支。它们的价值不止于消除样板代码。
2. **已经存在编辑器与机检基础。** 现行工具提供链接、引用索引和结构化诊断；ref 具备映射覆盖、路径与类型等检查。不能把改进简化为“增加一个 LSP”或“开始写测试”。
3. **测试已经分层。** [GeneratedTestCasesRunTest:10](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/java/edu/fudan/lang/edl/compiler/tests/GeneratedTestCasesRunTest.java#L10)区分生成金样与执行验证；[RefExampleEndToEndTest:54](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/java/edu/fudan/lang/edl/compiler/tests/RefExampleEndToEndTest.java#L54)串联生成、Java 编译与模型测试。这是可继续扩展的基础，不是尚未建立的能力。

## R1

### 验证结果必须对应当前模型

**现状证据**

- [根构建:49](file:///Users/zhangtiange/Projects/lang-edl-v5/build.sh#L49)在普通模式下无参数调用示例构建。
- [示例构建:72](file:///Users/zhangtiange/Projects/lang-edl-v5/test/build.sh#L72)的普通测试分支仅在生成目录不存在时调用 `regenerate`；目录存在便直接 `mvn clean test`。它已提供显式 `--regen`，但根构建普通路径没有传入。
- [示例 Maven 配置:131](file:///Users/zhangtiange/Projects/lang-edl-v5/test/pom.xml#L131)添加已有生成源码目录，没有在 Maven 生命周期重新执行 EDL 生成。

**影响与性质**

这是可直接从脚本确认的验证链缺口：修改模型或生成器后，普通构建不保证示例工程使用新生成物。即使后续编译器 fixture 测试通过，也不证明这些示例模型刚被重新生成。本轮没有刻意制造旧产物并运行复现，也没有发现或断言某次历史验收已因此错误通过。

**候选方向**

标准验证入口重新生成，或通过可信输入指纹证明生成物与模型、配置、编译器、运行时一致；结果明确列出生成、Java 编译、模型测试各阶段及跳过原因。

**代价与待决边界**

重新生成会增加耗时，还需面对模型与手写 Java 互相引用的自举依赖。输入指纹能保留增量速度，但必须覆盖所有影响生成的输入，否则只是另一种虚假保证。

**建议后续验证**

保持生成目录存在，修改模型或替换编译器，确认标准验证入口不能继续以旧产物报告成功；分别核对全新检出和增量修改路径。

## R2

### 业务声明不能只被语法接受

**现状证据**

- [文法中的实体:43](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/Edl.xtext#L43)将 `constraints` 与 `features` 分开保存；[constraint 文法:225](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/Edl.xtext#L225)接受名称、消息和表达式体。
- [EntityInferrer:221](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EntityInferrer.xtend#L221)生成实体成员时遍历 `features`。在本轮检查的主生成／校验源码中，没有找到执行 `constraints` 或对该未实现能力给出专用诊断的路径。

**影响与性质**

这是已有语法与可执行承诺之间的缺口，不是建议再发明一种约束语法。人可能以为已经审查并落实了一条不变量，AI 也可能把增加 `constraint` 当成修复；实际不能据此认定任何检查时机或失败门禁存在。

`required` 等既有修饰符也应按各自准确含义理解：构造参数要求、可空性、持久化约束和业务不变量是不同承诺，不宜混成一个“必填”。本轮不建议直接改变其已有语义。

**候选方向**

先明确“已支持／不支持／有运行前提”的构造契约，对没有兑现执行语义的业务声明给出明确诊断；随后再讨论不变量究竟在创建、动作结束、持久化或其他边界检查。

**代价与待决边界**

诊断可能影响既有模型；自动执行约束则涉及暂态对象、跨对象一致性、事务及失败处理，不能把所有约束简单插进 setter。告警还是错误、先诊断还是实现，需要逐项裁决。

**建议后续验证**

最小模型中的约束违反不能静默通过：能力未支持时有明确诊断；若决定支持，须同时验证正确输入、错误输入及失败后的状态。

## R3

### 创建与事件语义应当可预测

**现状证据**

- [CollectionPropertyInferer:197](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/CollectionPropertyInferer.xtend#L197)把组合成员创建的 `updater.apply(...)` 放在存在自动启动状态机的条件分支内。[PurchaseImpl 金样:113](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/golden/generation/entity-basic/demo/basic/impl/PurchaseImpl.java#L113)中，带 `updater` 参数的创建方法确实没有调用它。这是静态可见的初始化缺口，仍需最小运行用例确认影响。
- 普通实体的[带初始化创建路径:285](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EntityInferrer.xtend#L285)是对象工厂创建、初始化回调、启动状态机；并非所有外观相近的创建入口都自动具有相同语义。
- [StateMachineInferrer:442](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/StateMachineInferrer.xtend#L442)生成的信号调用依次包含状态检查、前置监听、动作、日志及后置监听。[EntityInferrer:439](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/EntityInferrer.xtend#L439)直接循环调用监听器，不自动开启独立事务，也不隔离监听器异常。
- [概览:155](file:///Users/zhangtiange/Projects/lang-edl-v5/language/00-mental-model.md#L155)用“允许独立事务／失败隔离”区分监听器，容易被理解为构造自带这种保证；[事件详规:331](file:///Users/zhangtiange/Projects/lang-edl-v5/language/36-events.md#L331)则明确说明默认同步、没有新事务。这是需要统一的解释口径。

**影响与性质**

初始化回调被跳过属于具体实现缺口；同步监听本身是合理的设计选择，不是缺陷。问题是人的理解和 AI 的推断必须与实际调用时序一致，不能把“事件”直接等同于“异步、提交后或最终一致”。

**候选方向**

先统一并验证创建、初始化、启动、发事件的顺序及监听器失败传播规则；对于没有满足运行前提的事件声明提供可观察反馈。是否引入显式异步／提交后构造，暂不预定。

**代价与待决边界**

改变时序可能改变历史业务行为；新增异步语义还涉及重试、幂等和投递可靠性，不能只增加一个修饰符。

**建议后续验证**

覆盖有／无状态机的组合成员初始化、启动监听器读取初始化值、监听器抛异常及事务回滚结果。生命周期 `entityCreated` 与 `entityStarted` 不能混同：当前[任务 DAO:245](file:///Users/zhangtiange/Projects/lang-edl-v5/edl-runtime/edldomain/src/main/model/tsktask.edl#L245)显式触发前者，不能照抄旧文档中“仅编码服务调用”的全仓结论。

## R4

### 组合与引用的可变性边界应能被检查

**现状证据**

- [PurchaseImpl 金样:98](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/resources/golden/generation/entity-basic/demo/basic/impl/PurchaseImpl.java#L98)的组合集合 getter 直接返回内部集合；`removeFromLines`／`removeAllLines` 才调用对象工厂删除。直接 `clear()` 绕过了这些生成的管理动作。这里只确认代码路径不同，不声称已实测数据库最终结果。
- [RefValidator:62](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/validation/RefValidator.xtend#L62)禁止契约字段直接引用实体等类型，但允许 datatype，未在该检查中递归验证其内容。
- [RefBindingInferrer:97](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/edu.fudan.lang.edl/src/edu/fudan/lang/edl/jvmmodel/RefBindingInferrer.xtend#L97)生成从来源 getter 到契约 setter 的赋值，没有在映射层复制对象。对于 Date 或可变 datatype，不能仅凭“快照”这个名字认定内存对象已经隔离；标量不可变值不受同样影响。

**影响与性质**

开放集合 API、可变 datatype 都是既有选择，不等于功能没有实现。但如果必须靠人和 AI 永远记住“不要直接改集合”“不要原地改快照中的对象”，模型局部审查就不足以确认生命周期和隔离边界。

**候选方向**

分别讨论组合集合是否对外只读、哪些入口承担关系维护，以及哪些类型可安全进入快照、是否递归检查／复制。优先加强既有承诺，不直接把 `entity` 重定义为聚合根。

**代价与待决边界**

集合只读视图会影响现有调用和生成器自身用 getter 添加元素的实现；复制和递归检查涉及循环类型、外部 JVM 类型及 ORM 映射。究竟禁止、复制还是明确共享，必须先定义目标语义。

**建议后续验证**

验证直接集合修改是否被拒绝或具有等价维护效果；创建 ref 后原地修改来源中的可变值，核对快照是否符合选定语义。执行样本需要覆盖复合类型，不能以现有标量 ref 测试代替。

## R5

### 诊断与修复应返回模型，并标明证据新鲜度

**现状证据**

- [EdlIndexCli:775](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/cli/src/main/java/edu/fudan/lang/edl/cli/EdlIndexCli.java#L775)已经生成带 severity、code、syntax、range 的诊断。[索引入口:148](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/cli/src/main/java/edu/fudan/lang/edl/cli/EdlIndexCli.java#L148)允许模型有错误仍输出部分索引并返回成功，这是编辑器的合理需求；不能把索引进程返回 0 当成模型校验通过。
- [EdlLspServer:269](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/cli/src/main/java/edu/fudan/lang/edl/cli/EdlLspServer.java#L269)在编辑时只更新缓冲区，保存才安排重索引；[发布诊断:414](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/cli/src/main/java/edu/fudan/lang/edl/cli/EdlLspServer.java#L414)未透传诊断 code，也未附文档版本。未保存编辑可能仍显示已保存文本对应的诊断。
- [GeneratedTestRunner:231](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/java/edu/fudan/lang/edl/compiler/tests/GeneratedTestRunner.java#L231)在 javac 失败时只拼接诊断种类和消息，没有输出诊断对象中的文件、行、列；同一辅助器已保留测试方法名和完整异常栈，后者应保留。
- [示例生成脚本:51](file:///Users/zhangtiange/Projects/lang-edl-v5/test/build.sh#L51)删除 `*._trace`。因此应先核实可复用的 Xtext 跟踪能力，而不是断言底层完全没有映射设施。

**影响与性质**

“当前屏幕没有错误”“索引成功”“生成源码编译成功”是不同事实。若不区分，AI 和人都可能在旧诊断或丢失位置的报错上反复猜测。

**候选方向**

先保留现有诊断 code、原始 Java 位置和当前文本／已保存快照标识，统一各阶段结果的表达；再验证并复用来源映射，使失败能定位到 EDL 构造或 `test-op`，同时允许展开 Java 栈。

**代价与待决边界**

字段透传和原始位置保留相对局部；未保存文本的增量校验、异步诊断一致性和完整生成映射成本更高。不能承诺所有生成行都能一一还原成模型行。

**建议后续验证**

未保存编辑后诊断能明确表示过期或对应当前版本；故意引入生成后编译错误和模型断言失败，核对失败阶段、位置与修复入口。

## R6

### 持续修改需要语义变化和版本证据

**现状证据**

- [EdlIndexCli:353](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/cli/src/main/java/edu/fudan/lang/edl/cli/EdlIndexCli.java#L353)以文件路径加字符偏移作为符号 ID。它适合单次索引，但移动文件或在前面增加文本就会改变 ID，不能直接视为跨版本稳定身份。
- 当前生成金样提供 Java 文本变化证据；[执行 fixture 名单:34](file:///Users/zhangtiange/Projects/lang-edl-v5/lang-edl/compiler-tests/src/test/java/edu/fudan/lang/edl/compiler/tests/GeneratedTestCasesRunTest.java#L34)是显式集合，另有独立 ref 端到端测试。这些证据不能直接回答业务模型变化影响了哪些调用方、存量数据和验收场景。
- 附件[索引:75](file:///Users/zhangtiange/Projects/edl-repo/INDEX.md#L75)称其中的编译器目录是指向现行仓库的软链、运行时为 4.0.0；本次文件系统检查确认它是独立目录，提交为 `122342a217caf138f0cef1fe51072cf4aa55c891`，不同于现行基线。现行[README:202](file:///Users/zhangtiange/Projects/lang-edl-v5/README.md#L202)标明运行时 5.0.0。历史导航不能当成当前版本事实。

**影响与性质**

既有索引、金样和交付语料都是资产，但它们回答的问题不同。仅凭 Java diff 或某份旧文档，不能确认一次模型／工具升级是否改变业务含义。

**候选方向**

从已有索引延伸出面向人的声明与 API 差异、引用影响和关联验证场景；记录模型及工具身份，选少量代表性交付项目形成按版本标注的回归语料。区分业务模型变化与编译器语义变化，不默认建立全部历史版本的兼容负担。

**代价与待决边界**

跨版本身份、重命名匹配和语义 diff 容易扩大工程范围；建议先围绕状态、关联及生成 API 的少量变化类型讨论。数据迁移、业务结果等不能只由静态 diff 宣告兼容。

**建议后续验证**

用重命名、状态调整、关系调整和工具升级等不同变化，检查报告能否区分纯位置变化与真实行为／契约变化；历史样本的版本和验证层级必须可查。

## 本轮结论

先提高已有语言承诺及验证证据的可信度，再决定是否增加表达能力。六个方向的顺序、边界与成本还需用户裁决，具体讨论入口见 [逐项讨论清单](02-discussion-backlog.md)。
