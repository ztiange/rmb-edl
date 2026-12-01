# Eclipse 配置与日常使用

## 当前配置（2026-12-01，Eclipse 保存后自动生成）

`rmb-domain` 已启用 Xtext builder，并在 Java builder 之前执行。打开 Eclipse 的
**Project → Build Automatically** 后，保存 `.edl` 就会更新生成的 Java。

- 模型仍放在 `src/model`、`src/test/model` 和 `src/test/acceptance`。
- Eclipse 将主模型和测试模型分别生成到 `src-gen/eclipse-main` 和 `src-gen/eclipse-test`，两套 Java 类也分别输出到 `src-gen/` 下。
- `runtime-models/` 仍供编辑器解析模型继承。JDT 排除生成目录里的 `edu/**`，运行时类由依赖 JAR 提供。
- Maven 和 `build.sh` 继续使用 `target/` 下的产物。Eclipse 的 Java Build Path 不包含 Maven 的生成目录。

隔离工作区验证了未保存的编辑校验、保存后的增量生成及主代码与测试代码编译。刷新原项目后，Eclipse 完成构建，Problems 面板显示 0 errors。

## 变更前配置（仅供查阅）

`rmb-domain` 使用命令行生成 EDL Java，Eclipse 负责 Java 编译和源码浏览。
以下是切换到 Eclipse 自动生成之前的配置和验证记录。

- `.project` 只保留 `org.eclipse.jdt.core.javanature` 和 `org.eclipse.jdt.core.javabuilder`，不启用 Xtext nature / builder。
- Java 主源码来自 `src/main/java`、`target/edl-gen`，Eclipse 输出到 `bin/`。
- 测试源码来自 `target/test-edl-gen`，与 `src/test/resources` 一起标为 test source，输出到 `target/eclipse-test-classes/`。
- 保留 `src/model`、`src/test/model`、`src/test/acceptance`、`runtime-models` 的 source folder 登记，供模型编辑器使用；测试模型目录同样标为 test source。
- `src-gen` 不在 Java build path 中；其中旧文件不参与 Java 编译。
- `.settings/org.eclipse.jdt.core.prefs` 设置 `org.eclipse.jdt.core.builder.resourceCopyExclusionFilter=*.launch,*.edl,*._trace`，避免将 EDL 和 trace 文件复制到 Java 输出目录。
- `.edl` 仍用 EDL 编辑器打开。若出现 “Convert to an Xtext project?”，选择 **No**；本工作空间已选择记住该决定。

该配置关闭工作空间构建期的 EDL 自动生成与全工程校验；完整 EDL 验证和测试由 `build.sh` 执行。打开文件时仍可能产生编辑器局部校验提示。

## 修改模型后的步骤

```bash
cd /Users/zhangtiange/Projects/rmb-edl/domain
./build.sh
```

构建成功后，在 Eclipse 中选中 `rmb-domain`，执行 **Refresh（F5）**。
Java 自动构建开启时会重新编译；仍有旧 Java 诊断时，执行 **Project → Clean…**，只勾选 `rmb-domain`。
不要把 `src-gen` 重新加入 build path，也不要再次启用 Xtext builder；这会重新混入两条生成链。

首次导入使用 **File → Import… → General → Existing Projects into Workspace**，选择 `domain/`。
当前 `.classpath` 使用本机 Maven 仓库绝对路径，不建议通过 m2e 重算覆盖这些设置。
`.project`、`.classpath`、`.settings/` 是被 gitignore 的本机配置。

## 本次验证

- `./build.sh` 完整通过：156 个测试，0 failure / 0 error / 0 skipped。
- 使用 Eclipse 的 65 个依赖 jar 编译命令行生成的主源码与测试源码，`javac` exit 0。
- Eclipse 加载配置并 Clean 重建后，清除旧 Xtext builder 留下的 466 条错误标记；再次 Clean 重建没有恢复错误。
- Problems 面板显示 **0 errors、132 warnings**；没有修改警告级别或 Problems 过滤器。
- 重新打开 `authorder.edl`，高亮正常，无重复类型红叉；主源码与测试源码均已输出 `.class`，两个输出目录都没有 trace 文件。

<details>
<summary>历史配置与排查记录（不作为当前配置步骤）</summary>

# 在 Eclipse 里打开 rmb domain

`domain/` 原本是「Maven + build.sh」工程：`.edl` 在 `src/model`、`src/test/{model,acceptance}`，
`build.sh` 调 `edl-compiler.jar` 生成到 `target/edl-gen`（主）和 `target/test-edl-gen`（测试）。

## 关键约束：运行时模型在 jar 里

`edl.common` / `edldomain` 把模型 `.edl` 一起打进 jar（jar 根目录下的 `*.edl`）。
CLI 编译器会索引 classpath 里的模型，**Eclipse 插件不会**。所以 `extends UserActor` /
`extends BaseUser` 在 IDE 里解析不到（`UserActor` 在 `edldomain` 的 `process/User.edl`）。

绕过办法：把运行时模型复制进工程（已做，`runtime-models/` 已 gitignore）：

```bash
rsync -a --delete ../lang-edl-v5/edl-runtime/edl.common/src/model/   runtime-models/edl-common/
rsync -a --delete ../lang-edl-v5/edl-runtime/edldomain/src/main/model/ runtime-models/edldomain/
```

这样 Xtext builder 能看到它们，父类型解析正常（`super type not resolved` 归零）。

## 两套输出，谁编译谁

| 谁 | 输入 | 输出 | 是否进 Eclipse build path |
|---|---|---|---|
| `build.sh` / Maven | `src/model` + 测试模型 | `target/edl-gen`、`target/test-edl-gen` | ✅ 是（`target/edl-gen` 是 source folder） |
| Eclipse Xtext builder | 工程里所有 `.edl`（含 `runtime-models/`） | `src-gen/` | ❌ 否 |

也就是说：**Java 编译以 Maven 产物为准，Eclipse 的 Xtext builder 只负责 EDL 的编辑/校验/索引**。
`src-gen` 不进 build path，所以它生成到一半、或者某个模型生成失败，都不会让 Problems 出现成片红叉。

改了 `.edl` 后要更新可编译的 Java，仍然跑 `./build.sh`。

## 生成文件

| 文件 | 作用 |
|---|---|
| `.project` | 工程名 `rmb-domain`；Java nature + Xtext nature |
| `.classpath` | `src/main/java`、`src/test/resources`、`target/edl-gen` + EDL 目录（`src/model`、`src/test/model`、`src/test/acceptance`、`runtime-models`）作为 source folder + 65 个 jar（含 javax.persistence-api，见下） |
| `.settings/*` | UTF-8、compliance 21 |
| `runtime-models/` | 从 `edl-runtime` 复制的运行时模型（gitignore） |
| `src-gen/` | Xtext builder 输出（gitignore，不参与编译） |

### 为什么 EDL 目录也要是 source folder

`.classpath` 里 `src/model`、`src/test/model`、`src/test/acceptance`、`runtime-models` 必须登记为
**Java source folder**（虽然里面只有 `.edl`，没有 `.java`）。否则每个模型类都会报

```
The type ExpenseApplicationCategory is already defined in ExpenseApplicationCategory.java.
```

机制在 Xtext 的 `UniqueClassNameValidator`：编辑器把 DSL 推断出的类型和 build path 上同名
Java 再比一次。Eclipse 侧 `DeltaConverter.isDerived()` 只有在该类型**能映射到工程内某个
source folder**（`JavaProjectsStateHelper.initHandle` 返回 `IPackageFragmentRoot`）时，才把它
生成的 Java 认作 derived 而跳过索引。`.edl` 放在非 source folder 里时映射不到，生成的 Java
（`target/edl-gen/`、`src-gen/`）就被当成“另一个同名类型”参与比较，于是每个类一条。

这也是为什么 `edl-demo` 没这个问题：它的 `.edl` 就放在 `src` 这个 source folder 里。
新增/移动模型目录后，记得把新目录也加进 `.classpath` 的 `kind="src"` 项，并
`Project → Clean…` 一次。

### 为什么要 javax.persistence-api

当 EDL 资源不在工程里（比如从 jar 里被索引到），`EclipseEdlConfigProvider` 拿不到工程、
只能退回 `EdlConfig.Default`（`persistenceApi = javax`），于是生成 `javax.persistence.*`。
jar 里只有 `jakarta.persistence` 时，Xtext 的 `JvmAnnotationReferenceBuilder` 会抛
`IllegalArgumentException: The type javax.persistence.Embeddable is not on the classpath`，
整个模型的 Java 生成直接失败。把 `javax.persistence-api-2.2.jar` 放进工程 classpath 后
这条路径不再抛异常（生成的注解不进编译，无副作用）。

### 为什么要 xbase.lib 2.38.0

工程 classpath 上的 `org.eclipse.xtext.xbase.lib` **必须与 EDL 编译器所用的 Xtext 版本一致**
（当前 `lang-edl/cli` 是 2.38.0）。

2.4.2 的 `StringExtensions` 只有 `operator_plus(String, Object)`，没有 `(String, String)` 重载。
于是 `'UC1101-' + uuid.toString` 这类 `String + String` 同时匹配

- `ObjectExtensions.operator_plus(Object, String)`
- `StringExtensions.operator_plus(String, Object)`

编辑器报 `Ambiguous binary operation … both match`，一个工程里成片出现（所有字符串拼接）。
2.15.0 起补了精确重载，最精确的重载胜出，歧义消失。CLI 不报是因为编译器 jar 自带 2.38 的
`StringExtensions`；IDE 的类型解析走工程 build path，所以只看 `.classpath` 里的 jar。

**约束**：任何 EDL 工程的 build path 里，xbase.lib 都要 ≥ 2.15（推荐与编译器同版本 2.38.0）；
`lang-edl-v5` 的 BOM（`langlabruntime-dependencies`）已把 `xtext.runtime.version` 定为 2.38.0。
换 jar 或改 `.classpath` 后要 `F5` 刷新工程让 JDT 重建索引，残留红叉再 `Project → Clean…`。

## 导入

`File → Import… → General → Existing Projects into Workspace` → root 选 `domain/` → 勾 `rmb-domain`。

不要用 `Maven → Existing Maven Projects`：m2e 会按 pom 重算 classpath，把上面这些 jar 换掉。

## 已验证

- 用 `.classpath` 里那套 jar 编译 `src/main/java` + `target/edl-gen`：**0 error，516 个 class**。
- Eclipse 日志（本次会话）：`super type not resolved` 0 次，`Error calling inferrer` 0 次。

## 现状（2026-12-01 12:40 之后）

工程现在是**纯 Java 工程**（只有 Java nature，没有 Xtext nature）：

- Java 从 `build.sh` 的产物 `target/edl-gen` 编译（`javac` 实测 0 error / 516 class）；
- `.edl` 用 EDL 编辑器打开，有高亮/补全，但没有构建期的 EDL 校验与代码生成。

### 为什么不启用 Xtext builder

启用后，Xtext 会把 DSL 推断出的类型和 **build path 上已有的同名 Java** 判为重复
（`UniqueClassNameValidator`，即你看到的 `The type X is already defined in X.java`）：
`target/edl-gen` 里每生成一个类，DSL 里就报一次，约 465 条。

把 build path 切成 Eclipse 自己生成的 `src-gen` 是「正确」做法（生成文件是 derived，
不会触发该检查），但 IDE 里的跨资源引用解析有 bug：

```
cannot get inferred jvm element for proxy type: EntityImpl@… 
  (eProxyURI: platform:/resource/rmb-domain/src/model/authorder/task-driven.edl#|5)
  at EdlJvmAssociatons.getJvmElements
```

生成因此停在一半（353 / 约 600 个文件），`src/model/authorder`、`reimbursement` 等模型
的类型缺失，反而引入大量 `cannot be resolved`。CLI 路径不触发该 bug（一次性加载全部资源）。

**结论**：要让 IDE 里也是完整生成，需要修 `EdlJvmAssociatons.getJvmElements` 对
跨资源 proxy 的处理；在那之前，Java 走 build.sh、编辑器只读 EDL 是唯一无红的组合。


</details>
