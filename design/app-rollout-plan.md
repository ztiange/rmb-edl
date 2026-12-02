# 应用层分步实施计划（app / ui）

> 状态：2026-11-19 评审后定稿，按「一步一确认」执行。
> 上位文档：[application-architecture.md](application-architecture.md)（工程形态、分层与契约）；需求权威：[domain/spec](../domain/spec/README.md) 的用例；模块依赖：[00-architecture §3](../domain/design/modules/00-architecture/00-architecture.md)。
>
> 本文只安排**落地顺序与验收边界**，不新增也不改写业务规则；行为口径一律回到用例与已确认裁决。出现冲突时以 spec 与裁决为准，本计划随之修订。

## 1. 计划定位

前一路线「按模块整包铺开」已否决，原因：

- module-11 员工管理曾退出本期，2026-11-19 按 [REV-ORG-03](../domain/doc/decisions/2026-11-19-restore-employee-management.md) 恢复（步骤 3.5）；组织树与责任人查询仍不建；员工建档联动开通账号与离职终止范围的后续口径见 [REV-ORG-04](../domain/doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md)、[REV-ORG-06](../domain/doc/decisions/2026-11-19-resign-terminates-auto-provisioned-account.md)；
- 资金执行原排在备用金申请、结清之后，但其「已办理＋已匹配」是二者登记收付的前置，顺序倒置使前置步骤的「完成」不成立；
- 待评审事项（流水文件格式、报销限额来源等）被写成实施承诺。

本计划改为：**以可观察业务结果划分交付片段**。大用例可按片段验收，但用例的完整验收责任不变——片段未覆盖的主流程与已确认变体，在后续片段补齐并声明覆盖。

## 2. 执行纪律

### 2.1 每步两个人工门

| 门 | 内容 | 通过条件 |
|---|---|---|
| 实施前确认 | 用例范围、页面草图（含空 / 加载 / 错误 / 无权限态与关键交互路径）、动作与权限点、验收场景、本步不做的事、本步待确认项 | 用户确认后才开始编码 |
| 实施后验收 | 自动化测试结果、可操作页面、人工检查清单、遗留问题 | 用户确认后才进入下一步 |

确认总路线不等于授权连续执行；每步结束即停，等确认。domain 侧的修改不在这两个门内自动获得授权，须另行通过 2.3 的 domain 变更门。

### 2.2 单步完成定义

- **后端**：Controller（HTTP 参数 ↔ DTO、会话身份、调用前 `@RequiresPermission`）→ AppService（`@Transactional` 编排）→ 生成的 DAO / 服务 bean。不复制领域逻辑；写操作在本事务内重新加载实体。
- **前端**：页面可回溯用例编号；菜单与按钮显隐只依据权限点 API，不自行推断；信息层级与交互按 §2.4 执行。
- **数据**：不硬编码业务事实；外部依赖（预算、报销外置审批）走 fixture 桩，并在界面与文档明确标注为桩；员工档案与收款账户自步骤 3.5 起由员工模块维护，开发环境由种子播种并标注为桩。
- **验收**：spec 主流程 + 状态为「已确认」的变体；待裁决分支不实现，挂 TODO 并在交付说明中列出。
- **应用层自动化测试**：至少覆盖会话鉴权、越权拒绝、本人办理约束、事务失败回滚、跨模块记账一致性各一条；页面隐藏不等于后端授权。

### 2.3 domain 回照与变更门

实施不止向前铺应用层，每步还要回头检验 domain 设计在业务与结构上是否仍然成立；改动 domain 是另一道门，不与应用层实施一并授权。

- **每步回照**：对照本步用例检查概念边界、聚合归属、状态迁移与跨模块协作是否合理；app 层是否被迫绕开模型或用重复逻辑弥补。
- **依赖检查**：以 [00-architecture §3](../domain/design/modules/00-architecture/00-architecture.md) 的依赖表与方向规则为准，检查 design（UML / 设计书）与 EDL（`domain/src/model`）是否出现新的循环或越界引用；模块边界按业务责任判断，不以现有类结构为准。
- **结论入报告**：每步验收报告写明「无需修改 / 建议修改（已确认）/ 遗留待评估」，并给出证据（用例条目、依赖表条目、冲突现象）。
- **修改必须人工确认**：涉及 spec、UML、EDL 模型、模型测试或验收测试的改动，先提出「问题 — 业务依据 — 影响面（模块 / 用例 / 测试）— 建议改法 — 回归范围」，经用户确认后才实施；确认前不写代码。
- **不得以 app 层掩盖 domain 缺陷**：发现概念、命名、关联或依赖不合理时，不在应用层复制领域逻辑或加旁路开关绕过，先按上一条立案。
- **改后回归**：domain 修改完成后重跑 `domain/build.sh`，并补跑受影响用例的验收测试与相关 app 集成测试。

### 2.4 UI 设计纪律（信息层级与交互）

页面靠布局、分区和组件标题表达含义，不靠解释性文字堆叠；交互设计优先于装饰。

- **不写重复说明**：不出现复述标题、字段名或列头的说明段落、脚注与常驻提示；一个区域一个标题，层级由布局表达（分栏、分组、间距、表格列头、状态徽标）。
- **文字只用于控件无法表达的三类信息**：破坏性 / 不可逆操作的后果、跨主体或跨期间的业务影响、领域规则无法落到控件上的约束（如净额公式）。放在动作旁，不在页面顶部堆叠。
- **状态优先**：每个页面先定义空态（为什么空 + 下一步动作）、加载态（骨架 / 占位）、错误态（就地，贴字段或行）、无权限（不渲染入口，直链给出无权限与返回路径）、成功回执；不用说明段落解释系统如何工作。
- **交互先于样式**：先定主操作入口、单条与批量、二次确认范围（不产生后果的操作不弹确认）、取消与撤销、防重复提交、键盘 Enter / Esc、焦点落点与失败重试，再写组件。
- **草图必须带状态**：实施前确认的页面草图画出上述状态与关键交互路径，不只静态版式；交互方案有取舍时先讨论再写代码。
- **走查要求**：验收时在浏览器实际走查主路径与至少一条失败路径，交付「页面状态清单 + 交互走查记录」；curl 通过不等于页面可用。

## 3. 待确认事项

以下事项未裁决前，对应步骤只做到「确认前置」为止，不得以假设填充。

| 编号 | 事项 | 阻断步骤 | 依据 |
|---|---|---|---|
| Q1 | 首个管理员的初始授权方式（种子配置一次性授予，或站外初始化），以及「账号名 admin 不代表特权」的落地方式 | 1、3 | UC-12-01 §7。**已裁决**：受控首启引导；目录与角色由 EDL `upgrade` 初始化，账号→角色绑定由应用层幂等执行，admin 无隐式特权。**已落地**（2026-12-02，[REV-AC-10](../domain/doc/decisions/2026-12-02-admin-management-only-bootstrap.md)）：`AdminBootstrap`／`AdminProvisioner` 在页面通道开发与生产同一段执行，生产缺 `RMB_ADMIN_INITIAL_PASSWORD` 拒绝启动；admin 定位为管理侧全权、无业务权限与员工流程身份 |
| Q2 | 资源码 / 动作码命名规范（模块前缀、动作动词） | 1 | UC-12-01 §7 码唯一性。**已裁决**：模块包名作资源码 + 封闭动作动词表 |
| Q3 | 流程责任人来源（RBAC 角色成员或额外配置）及唯一性保障 | 5、8–12 | [workflow-integration](../domain/spec/cross-cutting/workflow-integration.md) WF-R3/R4。**已裁决**：流程职责由 UC-11-05 配置（[REV-ORG-08](../domain/doc/decisions/2026-11-20-process-duty-configuration.md)），职责未指定时解析失败、提交阻断 |
| Q4 | 收款账户快照的员工主数据 fixture 形态（户名 / 账号来源） | 4、5 | UC-01-01 §3 前置条件 2、UC-01-02 §3 前置条件。**已裁决**：仅非 prod 由开发种子幂等播种员工档案与收款账户，页面标注为开发桩。费用归属已按 [REV-ORG-05](../domain/doc/decisions/2026-11-19-cost-center-external-catalog.md) 改由外部成本中心系统提供，开发种子只播种外部系统桩的目录项与员工授权关系 |
| Q5 | 预算系统桩的口径：占用、释放、消耗三类调用的可观察结果与失败注入 | 5、10 | UC-01-01 V5/V6、UC-02-02 §7。**已裁决**（[REV-EXP-49](../domain/doc/decisions/2026-11-23-external-budget-and-limit-interface.md)）：占用、释放、消耗均可观察；消耗只登记消耗事实、不扣可用预算、不做冻结转消耗关联；本期不实现失败注入，失败路径由领域测试直接构造端口异常 |
| Q6 | 银行流水文件格式与必填字段（样例仅供评审） | 6 | UC-13-01 §3、格式待评审。**已裁决**（[REV-EXP-43](../domain/doc/decisions/2026-11-20-bank-statement-import-format.md)）：单 sheet Excel、必填字段集合、借＝付款/贷＝收款、抬头账号匹配已登记公司账户 |
| Q7 | 报销外置审批结果的登记方式（人工登记接口或桩） | 11 | UC-02-02 §5 步骤 5、§7。**已裁决**（[REV-EXP-47](../domain/doc/decisions/2026-11-21-reimbursement-approval-internal.md)）：审批不外置，用本系统 `process` 建模，与备用金费用申请同形态（单节点、按「财务审批」职责解析）；办理权限 `reimbursement:approveFiling` 授予「费用审批人」角色 |
| Q8 | 报销限额来源本期处理（不设限额门禁并记录待决，或 fixture） | 10 | UC-02-02 §8。**来源已裁决**（[REV-EXP-49](../domain/doc/decisions/2026-11-23-external-budget-and-limit-interface.md)）：外部费控系统，与预算桩同一接口形态，不建限额规则领域模型；限额数据口径（返回键）与超标处置（V9 下调之外是否阻断/标记）仍待确认，实现门禁前须裁决 |
| Q9 | MySQL 8 最小兼容验证的时点（并入步骤 0 或随步骤 14） | 0 / 14 | 架构 §5、§7.2。**已裁决**：并入步骤 0，2026-11-19 已完成（8.0.46：update 建模 + 冒烟 + prod validate） |
| Q10 | 流程身份绑定所需的员工档案 fixture 来源 | 3.5 | UC-12-02 流程 E、REV-AC-07。**已裁决**（REV-ORG-03）：绑定对象来自员工档案；开发环境由种子播种 E1001/E1002，随建档自动绑定本人（REV-ORG-07），admin 保持纯管理账号 |

## 4. 步骤清单

### 步骤 0：基线体检

- **可见结果**：一条可信的当前基线——domain 构建、测试与 jar 发布成功，app 可打包启动，登录链路可用。
- **范围**：`domain/build.sh` 全量执行；`app/ui` 构建并入 `static/`；app 打包启动；登录 / 待首改 / 改密 / 权限点 / 登出冒烟；确认开发库现状与种子账号输出。
- **不在范围**：不改业务代码；不删除 `spike-boot/`（独立清理，单独确认）；不开展步骤 1 的代码工作。
- **验收**：构建与测试结果、冒烟记录、运行时基线版本信息（Spring / Hibernate / 运行时 jar）。
- **前确认项**：Q9。
- **状态**：2026-11-19 完成。

### 步骤 1：权限点与管理员初始化

- **可见结果**：明确的应用权限点清单与首个管理员的授权来源，供后续所有菜单与按钮引用。
- **范围**：确认 Q1、Q2；落权限点常量与 `@RequiresPermission` 使用约定；实现管理员初始授权的受控路径。
- **不在范围**：角色配置界面（步骤 3）。
- **验收**：非授权账号访问受保护端点被拒绝；种子路径不产生隐式特权；测试覆盖。
- **前确认项**：Q1、Q2。
- **状态**：2026-11-19 完成。目录与权限管理员角色由 `SeedAccessControl` upgrade（V_0_0 → V_0_1）登记，`GET /api/accessctl/catalog` 只读查询；domain 验收测试 2 项 + app 集成测试 2 项，MySQL 重启幂等复核通过。

### 步骤 2：本地账号开通与凭证生命周期

- **可见结果**：管理员可开通账号、重置临时密码、停用与启用；员工可完成首改与自助改密。
- **范围**：UC-12-02 流程 A/B/C/D 及 V1–V5、V7、V10（终止账号拒绝管理动作，REV-AC-09）；账号管理页面。
- **不在范围**：角色与授权（步骤 3）；流程身份绑定（步骤 3.5，随员工档案恢复）；员工建档联动开通与离职终止范围（步骤 3.5）。
- **验收**：账号标识重复拒绝、停用即时拒绝访问、启用恢复停用前状态、重置后回待首改；终止账号对启用 / 重置 / 停用 / 绑定一律拒绝。
- **前确认项**：临时密码来源、列表分页方式、流程身份列（2026-11-19 裁决：管理员自行输入 / 服务端分页 + 精确筛选 / 本步不展示）。
- **状态**：2026-11-19 实现完成，待验收确认后进入步骤 3。后端 `AccountAdminController`（列表 / 开通 / 重置 / 停用 / 启用，均需 `accessctl:manageAccount`）+ `change-password` 中文前置校验；前端账号管理页按状态渲染操作列。domain 回照结论：无需修改（复用 `Account` 状态机、`AccountService`、`AccountCriteria` 精确匹配）。app 集成测试 4 项、MySQL 8 端到端 19 项 curl、浏览器走查 10 步均通过；同时修正 pom 缺 `-parameters` 导致的端点运行期 500。

### 步骤 3：角色授权与访问控制配置

- **可见结果**：权限管理员可建角色、授予 / 停用 / 撤销授权、分配 / 移除成员、停用 / 启用角色；菜单随授权即时变化。
- **范围**：UC-12-01 步骤 1–5（步骤 1 目录登记由系统完成）与 V1–V3；前端菜单 / 按钮按权限点渲染。
- **不在范围**：资源与动作目录写入（`REV-AC-08` 定为代码声明 + 首启登记、界面只读，V5 运行期改名不提供）；流程 E 与 V8、V9（绑定流程身份，随步骤 3.5 员工档案提供绑定对象）；动作删除（V4 延期）；权限管理员与账号管理员职责分离（§8 TODO）。
- **前确认项**：目录登记形态、domain 扩展、身份绑定时机、页面形态（2026-11-19 裁决：目录维持只读并修订 spec / 只增 `RoleCriteria` / 本步延后绑定 / 单页左右分栏）。
- **验收**：四条件判定（账号正常 ∧ 角色启用 ∧ 授权启用 ∧ 资源动作匹配）；授权与分配幂等；配置变更即时生效；越权访问后端拒绝（前端隐藏不作为依据）。
- **状态**：2026-11-19 实现完成，待验收确认后合并 worktree。后端 `RoleAdminController`（11 个端点，均需 `accessctl:configure`）；前端角色页左列表 + 右授权矩阵与成员；domain 仅新增 `RoleCriteria`（105 项模型测试通过）。app 集成测试 5 项（全量 14 项）、MySQL 8 端到端 77 项 curl、浏览器走查 10 步 + 修正复核 3 项均通过。

### 步骤 3.5：员工档案与离职联动

- **可见结果**：组织管理员可建立员工档案（同时自动开通同工号登录账号并绑定该员工流程身份、一次拿到临时密码）、维护姓名 / 收款账户 / 费用归属、登记离职；账号管理可为手工开通账号绑定流程身份；离职同时终止其绑定账号与同工号未绑定账号（终态，不可再启用）。
- **范围**：UC-11-01 主流程与 V1–V8、UC-11-02 主流程与 V1–V3；UC-12-02 流程 E、F、G 与 V6、V8–V12（REV-ORG-03 恢复、REV-ORG-04 建档联动开通、REV-ORG-07 开通即绑定、REV-AC-09 终止终态、REV-ORG-06 离职终止范围）；员工管理页面与账号管理「绑定流程身份」入口（手工与存量账号）。
- **不在范围**：为存量员工回溯补开账号（REV-ORG-04 结论 6，由账号管理员手工补建）、组织树与汇报关系、UC-11-04 责任人与职责查询。
- **验收**：工号重复、同工号账号被占用与空姓名拒绝，且失败后无档案残留；收款户名与姓名不一致拒绝；维护不改工号、不改既有快照；建档响应返回一次性临时密码且可直接登录，账号已代表该员工（流程身份未成立的陈旧口径由 REV-ORG-07 取代）；离职为终态，绑定账号与同工号未绑定账号一并终止且不可启用，已绑定其他员工的同工号账号不随离职终止，在途借款与报销不阻塞。
- **前确认项**：已裁决（REV-ORG-03）：人员资料纳入档案、离职不阻塞、户名须等于姓名、费用归属允许多个、档案可编辑、离职后只读；（REV-AC-09）：账号增设「终止」终态、仅员工离职联动进入、离职时已停用账号一并转终止；（REV-ORG-04）：账号标识等于工号、临时密码一次性返回、开号与建档同成败；（REV-ORG-07）：建档开通即绑定流程身份、冲突则跳过；（REV-ORG-06）：离职一并终止同工号未绑定账号，归属以绑定为准。
- **状态**：2026-11-19 实现完成。domain：`Employee` 增收款账户与费用归属、`EmployeeCostCenter`、`EmployeeCriteria`、`EmployeeService`（建档 / 维护 / 离职）；`accessctl.integration.EmployeeAccountProvisioningEvents` 监听员工创建完成、以工号开通待首改账号（失败回滚建档），`AccountService.issueOneTimeTemporaryPassword` 提供一次性临时密码；`EmployeeProfilePort` 改读员工档案。模型测试 121 项全通过（含 UC-11-01 建档开号验收、UC-12-02 自动开通流程 G）。app：`EmployeeAdminController` 建档返回 `{employee, temporaryPassword}` 并预检 `ACCOUNT_ID_TAKEN`，离职终止绑定账号与同工号未绑定账号（`terminatedAccounts`）；员工页建档后一次性弹窗展示临时密码（不可再取提示）；开发种子 E1001/E1002 建档即开号（不回溯存量）。app 集成测试 22 项通过，启动后 curl 冒烟：建档返回临时密码、临时密码可登录、同工号账号占用返回 400 且无档案、离职返回 terminatedAccounts=1 且原密码登录被拒。
- **状态（历史）**：2026-11-19 首次实现（REV-ORG-03/REV-AC-09）：`organization:manageEmployee` 与 `organization-admin` 角色（`SeedOrganizationCatalog` V_0_2 升级）、`EmployeeAdminController` 5 个端点、离职联动终止（`terminatedAccounts`）、开发种子 E1001/E1002 与 admin 流程身份、账号管理对终止账号四处守卫；当时模型测试 115 项、app 集成测试 20 项通过。
- **状态（REV-ORG-07）**：2026-11-19 改为建档自动开通即绑定流程身份。domain：监听器新增 `AccountService.tryBindEmployeeUser`（冲突则跳过、不阻断建档），`AccountLifecycleTest` 与 UC-11-01 验收同步；app：建档响应新增 `workflowIdentityBound`，员工页弹窗展示绑定结果，手工开通账号的绑定入口仍在账号管理（仅对未绑定账号展示）；开发种子改为把 E1001 账号密码重置为开发约定值，admin 不再占用员工流程身份。

### 步骤 4：直报事由登记

- **可见结果**：第一个完整业务页面——员工登记直报事由，形成可被报销引用的费用申请单。
- **范围**：UC-01-02 主流程与已确认变体；申请单列表与详情。
- **不在范围**：报销引用（步骤 10）；预算与收款账户以外的结算动作。
- **验收**：登记结果可观察（申请单生效、事由与归属定格、零余额往来账户开立）、重复登记与本人办理约束按用例拒绝。
- **前确认项**：Q4（已裁决：开发种子播种员工、收款账户与费用归属）；身份来源（开发种子绑定 admin 流程身份）；新增权限点 `authorder:registerDirect`；新增 `ExpenseApplicationCriteria`（2026-11-19 裁决）。
- **状态**：2026-11-20 验收确认（验收记录见下）。domain：新增 `ExpenseApplicationCriteria`（按申请人 ref 身份 id 筛选；`source` 是 ref 契约保留名，不入查询条件）、`ExpenseApplicationService.abandonDirectDraft`（本人办理守卫在服务层）、`SeedAuthorderCatalog` 升级登记 `authorder:registerDirect` 与「报销经办」角色；模型测试 123 项通过（新增 `DirectApplicationTest` 2 项）。app：`DirectApplicationController` 7 个端点（列表 / 建档 / 详情 / 修改 / 提交 / 作废 / 表单前置信息，均需 `authorder:registerDirect`），非本人申请按不存在处理，未绑定员工流程身份的账号 403 `EMPLOYEE_IDENTITY_REQUIRED`；开发种子把 E1001 绑定报销经办角色。前端：直报事由登记页（列表、保存 / 整体修改草稿、提交登记、作废，展开行展示收款账户与留痕），菜单与路由守卫共用 `authorder:registerDirect`。
- **验收记录**：domain 123 项、app 99 项测试通过（含 `UC0102DirectApplicationAcceptanceTest` 4 项、直报全闭环 E2E 1 项、`UpgradeChainConvergenceTest` 57 项、旧版 `UpgradeChainIntegrationTest` 14 项；后两者已随 `c5e61a4` 变更，99 项与步骤 5、6 记录的 52 项差异全部出自此处，见步骤 5 遗留④）；打包后既有开发库（`V_0_2`）与全新内存库首启均收敛至 `V_0_3`；浏览器走查覆盖新建 / 修改 / 提交 / 作废、展开行留痕与无权限态 403。
- **遗留**：升级链相关的技术遗留（链后段漏跑、缺显式发布目标、整链单事务、稳定历史身份与多实例锁、编译器与运行时同源、集成测试常量同步）均属 upgrade 机制，已自本计划解除，现状与裁决入口见 [edl-evolution/04](../../lang-edl-v5/edl-evolution/04-upgrade-review.md)；本步不另设追踪。
- **取代**：2026-11-21 [REV-EXP-45](../domain/doc/decisions/2026-11-21-direct-report-unified-submission.md) 取消直报独立登记，并随 [REV-EXP-46](../domain/doc/decisions/2026-11-21-direct-draft-concurrency-and-entry-scope.md) 改由步骤 10 的直报填报页承接；本步独立申请页与 `authorder:registerDirect` 作为历史实现保留记录，重建后下线，不再作为直报的验收基线。

### 步骤 5：备用金申请（至放款安排形成）

- **可见结果**：员工填写并提交备用金申请，经系统内审批后生效，自动形成放款安排；出纳可见待办理安排。
- **范围**：UC-01-01 步骤 1–7、V1、V2、V3、V5、V7、V10；申请填报页、审批工作台、待办理安排列表。
- **不在范围**：办理声明与放款登记（步骤 7 闭合）；放款未完成（V8）只呈现等待态；V6、V11 待裁决不实现。
- **验收**：额度与预算占用（Q5 桩口径）、驳回释放、预算不足阻断、收款账户必填、他人代办拒绝、审批只接受全额批准。
- **前确认项**：Q3、Q4、Q5。**Q3 已裁决**（[REV-ORG-08](../domain/doc/decisions/2026-11-20-process-duty-configuration.md)）：流程职责由 UC-11-05 配置，职责未指定时解析失败、提交阻断，不兜底；Q4 已裁决（见 §3）；Q5 按开发种子与预算桩口径实现，未另立裁决。
- **状态**：2026-11-20 实现完成（提交 `5bdc665`），待人工验收确认后进入步骤 7。
  - spec / design：新增 [UC-11-05 流程职责配置](../domain/spec/modules/module-11-organization/use-cases/UC-11-05-流程职责配置.md) 与 REV-ORG-08；UC-01-01 与 [workflow-integration](../domain/spec/cross-cutting/workflow-integration.md)、[process-responsibilities](../domain/spec/cross-cutting/process-responsibilities.md) 同步投影；组织模块视图与依赖表随职责配置更新。
  - domain：新建 `organization/duty.edl`（`DutyCode`、`DutyAssignment`、`ProcessActor extends UserActor`、职责解析服务）；备用金提交即建审批流程，审批人按「财务审批」职责解析；补充 `abandonAdvanceDraft`（V2）；新增待办理安排查询；`SeedAdvanceCatalog`（V_0_3 → V_0_4）登记 `authorder:applyAdvance`、`authorder:approveAdvance`、`fundexecution:handleArrangement`、`duty:configureDuty` 与费用申请人 / 财务审批 / 出纳 / 职责管理员角色。
  - app：`AdvanceApplicationController`（列表 / 表单前置信息 / 建档 / 详情 / 修改 / 提交 / 修订重提 / 作废，均需 `authorder:applyAdvance`）、`AdvanceApprovalController`（待办 / 详情 / 批准 / 驳回，均需 `authorder:approveAdvance`）、`FundArrangementController`（`GET /api/fundexecution/arrangements/pending`，需 `fundexecution:handleArrangement`）、`DutyConfigurationController`（目录 / 分配，需 `duty:configureDuty`）；`SessionSystemUserService` 改用 `ProcessActor` 身份桥；开发种子补流程职责、额度与预算。
  - ui：备用金申请、审批工作台、待办理安排、流程职责配置四页；菜单与路由守卫共用权限声明；直报列表按申请类别隔离，备用金单据不再出现在直报页。
- **验收记录**：2026-11-20 实测 `domain/build.sh` 全量 134 项、`app` 52 项（`mvn -o test`）全部通过。本步直接相关：`AdvanceApplicationControllerTest` 7 项（提交→审批→形成待办理安排、驳回释放预算并修订重提、预算或额度超限阻断、财务审批未指定时阻断、材料与收款账户缺失拒绝、本人办理与草稿作废、仅被指定审批人可见可办）、`DutyConfigurationControllerTest` 2 项、`AppPermissionCatalogTest` 5 项、`UC1105ProcessDutyConfigurationAcceptanceTest` 5 项、`DutyConfigurationTest` 5 项、`UC0101AdvanceApplicationAcceptanceTest` 7 项、`UC0101AdvanceFullCycleE2EAcceptanceTest`、`UC1302FundConfirmationAcceptanceTest` 2 项。
- **遗留**：① 步骤 5 的浏览器走查与 curl 冒烟已补做并留档（2026-11-20）：`app/data/demo/walkthrough-step5.js` 产出 `shots-step5/` 13 张截图，覆盖主路径（E1001 建单 3000 → 提交受理 → E1002 全额批准 → 待办理安排 3000.00）与两条失败路径（5 万超单笔上限被拒、E1002 直链越权 403 无权限页）；`app/data/demo/smoke-step5.sh` 与 `smoke-step5.log` 留 API 冒烟证据，HTTP 200/400/403 均符合预期（该目录已随 2026-11-23 清理删除，结论保留本记录）。步骤 4 已有走查记录，不在本项范围；② 办理声明与放款登记归步骤 7，V8 只呈现等待态；③ V6（预算系统不可用）、V11（终止放款）仍待裁决；④ 步骤 4 记录的「app 99 项」与本次实测 52 项口径不一致。**已核对闭合**：99 ＝ 28 ＋ `UpgradeChainConvergenceTest` 57（已随 `c5e61a4` 删除）＋ 旧版 `UpgradeChainIntegrationTest` 14；52 ＝ 28 ＋ 现集成测试 10 ＋ 本步 9（`AdvanceApplicationControllerTest` 7、`DutyConfigurationControllerTest` 2）＋ 步骤 6 的 3 ＋ 权限目录与直报测试各增 1。

### 步骤 6：流水批量导入

- **可见结果**：出纳导入网银流水文件，预览后整批入库或整批拒绝，批次结果可查。
- **范围**：UC-13-01 主流程与 V1、V3、V4、V5；预览与批次结果页面。
- **不在范围**：文件解析失败处置（V2 待评审）；流水定性、认领与账务侧处理。
- **验收**：去重键（公司账户＋流水号）、异常行整批拒绝、异币整批拒绝、特殊状态整批拒绝、批次留痕。
- **前确认项**：Q6。**已裁决**（[REV-EXP-43](../domain/doc/decisions/2026-11-20-bank-statement-import-format.md)）：单 sheet Excel（`.xls` / `.xlsx`）、必填字段集合、借＝企业付款 / 贷＝企业收款、抬头账号须匹配已登记公司账户；文件字节到已解析行的解析归应用层。
- **状态**：2026-11-20 实现完成（`bbf94ff` 裁决与模型、`f7fb3d5` 端点与页面），待人工验收确认。
  - spec / design：UC-13-01 §3 前置条件与 §7.1 字段口径落定；06 设计书与 UML 改为金额正数、方向单列、对方账号可空。
  - domain：`BankStatementRow` 增显式方向、行号与解析错误，新增 `BankStatementPreviewRow`；导入服务增加预览分类与整批拒绝；批次列表查询。
  - app：`BankStatementExcelParser`（表头定位、借贷归一、日期时间合并、解析错误落行）与 `BankStatementImportController`（预览 / 导入 / 批次）；`Permissions.importStatements` 与 `SeedFundImportCatalog`（V_0_4 → V_0_5）；`poi-ooxml 3.14`；公司账户清单由 `app.fund.company-accounts` 前置配置提供（开发桩，不建领域实体）。
  - ui：流水导入页（上传、分类预览、确认导入、批次留痕）。
- **验收记录**：2026-11-20 实测 `domain/build.sh` 全量 134 项、`app` 52 项全部通过。本步直接相关：`BankStatementImportControllerTest` 3 项（预览不落库→导入去重→批次统计；异常行整批拒绝并带行号；不可读文件与未登记抬头账号在受理前拒绝且不产生批次）、`UC1301BankStatementImportAcceptanceTest` 3 项、`FundExecutionTest` 8 项、`UpgradeChainIntegrationTest` 10 项（升级链收敛至 `V_0_5`）。
- **遗留**：① V4 已裁决（[REV-EXP-48](../domain/doc/decisions/2026-11-23-statement-import-currency-and-parse-failure.md)）：保持整批拒绝；文件不带币种列、按人民币解析，模型保留非 CNY 行拒绝守卫，UC-13-01 步骤 4/V4/§7.1 已同步；② V2 已裁决（同记录）：解析失败按前置条件在受理前拒绝、不建批次，本次实现即该口径；③ 浏览器走查已由步骤 13 全链 case 覆盖（两案例的流水导入与匹配均实拍取证）。

### 步骤 7：执行确认与备用金放款闭合

- **可见结果**：出纳对安排声明「已办理」，从待匹配列表发起匹配（自动 / 人工），匹配成立后系统登记放款与员工欠款；备用金申请用例至此完整验收。
- **范围**：UC-13-02 主流程、V1、V5、V7；UC-01-01 步骤 8–10、V8、V9；待匹配列表、匹配操作、解除匹配页面。
- **不在范围**：确认不成立后的升级处置（§8 TODO）；已登记收付后的错配纠正。
- **验收**：净额公式（同向合计减反向）、整组成立、主体唯一、解除匹配权限与「未被收付登记使用」双重校验、匹配失效后不得登记收付。
- **前确认项**：Q3。
- **状态**：2026-11-21 实现完成并通过自动化验收。
  - domain：`BankStatementDAO.findAllForCounterparty`、`MatchGroupDAO.activeMatches`、`FundConfirmationService.candidatesFor`（候选＝同对方账户、同基准日期、未被有效匹配占用）；解除权限口径统一为 `fundexecution:releaseMatch`，解除记录留痕（解除人、时间）；`SeedFundConfirmationCatalog`（V_0_6 → V_0_7）登记权限点并补授出纳角色。
  - app：`FundArrangementController` 增待匹配列表、声明已办理（凭证号可选）与候选查询；`FundConfirmationController`（自动 / 人工匹配、有效匹配组、解除）；`FundAutoMatcher` 按净额精确求组合（不跨对方账户与基准日、允许不同方向、单笔不拆分、搜索规模设上限）；`Permissions.RELEASE_MATCH`。**匹配成立后由应用层编排登记备用金放款**：`confirm` 成功回读来源费用申请，仅当生效方案仍待放款时调用 `registerDisbursement`。选应用层编排而非领域事件——登记放款仍以「已办理 + 有效匹配」为领域前置，既有领域验收语义不变，匹配确认本身不承载业务消费方语义。
  - ui：资金办理页三页签（待办理 / 待匹配 / 已匹配）；声明弹窗凭证号可选；匹配弹窗自动优先、失败可转人工勾选，附净额公式说明；解除匹配按权限渲染并整组确认。
- **验收记录**：2026-11-21 实测 `domain/build.sh` 144 项、app `mvn -o test` 58 项、`npm run build` 通过。本步直接相关：`FundConfirmationControllerTest` 3 项（声明→候选过滤→自动匹配→申请已放款；净额不符被拒后不同方向组合成立；未使用匹配可解除、无权限 403、已用匹配拒绝）、`FundExecutionTest` 8 项、`UC1302FundConfirmationAcceptanceTest` 2 项、`UC0101AdvanceFullCycleE2EAcceptanceTest`、`UpgradeChainIntegrationTest`（收敛至 `V_0_7`，历史 15 步）。
- **浏览器走查**：2026-11-21 临时库实测 E1001 建单 1,000 → E1002 全额批准 → 待办理出现放款安排 → 声明已办理 → 导入 `STEP7-PAY-001`（1,000、同对方账户与基准日）→ 自动匹配净额 1,000 → 已匹配页签留痕 → E1001 申请状态「已放款」；对已用于放款的匹配发起解除被拒（「匹配已用于收付登记，不能解除」）。
- **遗留**：① UC-13-02 §8 剩余待决：确认持续不成立的处置（待补 doc 理解手续费/部分到账实务后再裁决）、已登记收付后错配纠正（归属并入 UC3 核算与关账）；解除权限的角色分配已裁决为默认授给「出纳」角色（[REV-EXP-50](../domain/doc/decisions/2026-11-23-release-match-default-role.md)）；② V5 的恢复依赖补付或退款流水入库后重新发起，本步只验证「净额不符不成立」，补付流水入账归步骤 11 / 12；③ §7.3「解除与收付登记并发」仅由双方前置校验在事务内互斥守护，未做并发压测。

### 步骤 8：消费登记

- **可见结果**：员工登记个人消费主张，形成可被报销征召的消费账。
- **范围**：UC-02-01 主流程与已确认变体；消费账页面。
- **不在范围**：报销征召与占用（步骤 10）；费用标准判定（Q8）。
- **验收**：登记与修改、本人办理约束；消费登记时不关联任何申请单或报销单。
- **前确认项**：Q3。

### 步骤 9：收票与准入

- **可见结果**：员工登记票据，经校验后进入凭证池；准入与拒绝结果可查。
- **范围**：[UC-16-01](../domain/spec/modules/module-02-reimbursement/use-cases/UC-16-01-收票与校验准入.md) 主流程与已确认变体；提供收票与准入能力，在步骤 10 集成到报销填报；本期单张收票，批量上传延后（[REV-EXP-46](../domain/doc/decisions/2026-11-21-direct-draft-concurrency-and-entry-scope.md)）。
- **不在范围**：报销征召（步骤 10）；票面金额跨行分摊本期不做（[REV-EXP-46](../domain/doc/decisions/2026-11-21-direct-draft-concurrency-and-entry-scope.md)）。
- **验收**：主体校验、准入结果可观察、未准入票据不可被征召。

### 步骤 10：报销填报与提交

- **可见结果**：员工在报销编辑页完成材料准备与提交，失败后可修正续办；直报由同一份填报草稿整单填写、一次提交。
- **范围**：UC-02-02 步骤 1–4（含 §5.1）；V1、V2、V3、V4、V9、V11、V12、V14–V18；[UC-02-03](../domain/spec/modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md) 步骤 1–6 与 V1–V7；报销编辑页集成步骤 8、9 的材料准备能力；直报填报列表、整页编辑器与消费/票据录入弹层。
- **不在范围**：审批结论登记与认账（步骤 11）；结算方向分流（步骤 12）；UC-02-02/UC-02-03 §8 待决事项；批量收票与票面跨行分摊（[REV-EXP-46](../domain/doc/decisions/2026-11-21-direct-draft-concurrency-and-entry-scope.md) 延后）。
- **页面形态（2026-11-21 确认，2026-12-01 部分更新）**：列表支持同一员工多份草稿；编辑器分「申请信息 / 报销明细」两区，收款账户只读；消费与票据以弹层录入，票据单行归属、单张收票；保存草稿是唯一显式暂存，不做自动暂存；提交前与驳回后均可整单修改。直报权限点改为 `reimbursement:fileDirect`。2026-12-01 起按 REV-EXP-55：备用金放款后系统预建首张空白报销草稿，备用金填报页在有活动草稿时直接进入该单；同一申请至多一张活动报销单；直报已结清或已作废的填报可在原申请上「再报一笔」（补报），补报的事由与归属沿申请只读。
- **验收**：按 [UC-02-02 步骤 1–4](../domain/spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md#5-主事件流)与 [UC-02-03 步骤 1–6](../domain/spec/modules/module-02-reimbursement/use-cases/UC-02-03-直报填报与提交.md#5-主事件流)及各自变体核验；直报另需覆盖提交同成败、门禁或登记失败回草稿、多草稿分别提交、驳回修订、收款账户只读，以及补报与作废后重建（V8、[REV-EXP-55](../domain/doc/decisions/2026-12-01-auto-reimbursement-draft-and-single-active-order.md)）；备用金覆盖放款后预建草稿与活动单唯一；衔接场景见 UC-02-02 [§10](../domain/spec/modules/module-02-reimbursement/use-cases/UC-02-02-报销填报与结算.md#10-填报衔接验收要求)。
- **前确认项**：Q8（[REV-EXP-49](../domain/doc/decisions/2026-11-23-external-budget-and-limit-interface.md) 来源已裁决为外部费控系统；限额数据口径与超标处置仍待确认，门禁实现前须裁决）；REV-EXP-45、REV-EXP-46 已裁决页面与草稿口径。
- **状态**：2026-11-23 完成。直报路径 2026-11-21 落地；备用金填报路径随后实现，并经步骤 13 全新种子库 case2 走查验收。
  - spec / design：UC-02-03 与 REV-EXP-45/46 落定；01/04 设计书与 UML 同步为「直报申请随整单提交同成败成立、草稿不成立申请与账户」，直报不再独立登记。
  - domain：`ReimbursementOrder` 增直报填报标识与草稿期事由/归属/收款资料；新增 `ExpenseEntryService`、`InvoiceReceiptService` 与直报填报服务（建档、整单保存、同成败提交、驳回后同申请修订、作废）；UC-02-03 验收测试 10 项。
  - app：直报填报、消费登记、收票三个端点组；`CompanyRegistrationBootstrap` 从配置初始化公司登记；`DevSeed` 预置税验桩票号；权限迁移到 `reimbursement:fileDirect`；`ReimbursementFilingControllerTest` 7 项。
  - ui：直报填报列表（多草稿、状态与留痕）与整页编辑器（申请信息、明细、消费/票据弹层；收款账户只读；显式保存；提交同成败说明；作废终态）。
  - 备用金填报路径（2026-11-22）：`AdvanceFilingController`（引用已放款备用金申请建单；事由/归属/收款资料沿申请生效方案，单上不重复存；整单保存、提交、驳回修订、作废）与 `AdvanceFilingEditorPage`/`AdvanceFilingsPage`；`AdvanceFilingControllerTest` 6 项覆盖部分报销留余额、门票据不齐拒绝、驳回后同申请修订、本人办理与作废不动借款、未放款申请不可选；页面走查见步骤 13 case2（两笔报销冲同一借款）。
  - 2026-12-01 按 REV-EXP-55 补：放款后预建草稿（`FundMatchOrchestrator` 执行确认后幂等建单）、活动单唯一（创建/提交校验）、直报补报（`/from-application/{id}` 与「再报一笔」）、结清自动作废空白草稿；domain 验收 159 项、app 测试 115 项通过。
- **验收记录**：2026-11-21 `domain/build.sh` 144 项、`app` 54 项全部通过，`npm run build` 通过。浏览器走查覆盖建档、消费登记、收票准入、整单保存、提交、提交后只读、草稿作废与列表状态，无控制台错误；驳回后整单修订、驳回后作废与门禁回滚由控制层测试覆盖。2026-11-23 随步骤 13 回归复跑：`domain/build.sh` 147 项、`app` 77 项全绿；备用金填报路径随 case2 走查（24 步、44 张截图）通过。

### 步骤 11：认账与直报补付闭环

- **可见结果**：报销单在本系统审批工作台整单批准后即生效认账，直报形式形成补付安排，经声明与匹配后完成结算。
- **范围**：UC-02-02 步骤 5–12、V8、V10 及公共变体衔接；[REV-EXP-47](../domain/doc/decisions/2026-11-21-reimbursement-approval-internal.md) 内化的报销审批（`ReimbursementApproval` 流程实例、财务审批工作台）；认账冲减、预算消耗、补付安排形成、声明、流水导入与匹配结清。
- **不在范围**：备用金形式的退款、补付与平账（步骤 12）；两级审批拆分与审批人调整核准金额（REV-EXP-47 结论 2、5）。
- **验收**：认账冲减往来、预算消耗、整单批准/驳回、驳回回同一草稿后重提轮次加一并新建流程实例、财务审批职责未指定时提交整体回滚、补付等待态不提前结清、补付匹配失效不得登记。
- **前确认项**：Q7 已裁决（REV-EXP-47）。
- **状态**：2026-11-21 完成。
  - spec / design：UC-02-02 步骤 5–6 由「外置审批、只登记结论」改为系统内审批，并新增 REV-EXP-47；流程与责任人索引、workflow-integration、术语表同步；04 设计书与 UML 增加 ReimbursementApproval 流程。
  - domain：新增 `approval-process.edl`（`ReimbursementApproval` 字段快照、财务审批职责解析、整单批准与驳回、每轮一个实例）；`ReimbursementService.submitDirectFiling` 提交前预检审批人、提交事件后启动流程；权限目录升级 V_0_7→V_0_8 注册 `reimbursement:approveFiling` 并授给费用审批人角色；UC-02-02/UC-02-03 验收测试与模型测试同步。
  - app：`ReimbursementApprovalController`（待办只列流程职责指定给本人的实例，办理仍受 `approveFiling` 权限约束；审批意见必填；非本人或已办结按不存在处理）；`FundConfirmationController` 匹配成功后对报销来源的安排登记补付结清；`ReimbursementApprovalControllerTest`、权限目录与升级链断言同步。
  - ui：新增「报销审批」菜单与工作台（申请人、事由、归属、金额、轮次、职责标签，批准/驳回弹层与必填意见），仅持有 `reimbursement:approveFiling` 的账号可见；表格窄视口下表内横向滚动、操作列固定在右侧。
- **验收记录**：2026-11-21 `domain/build.sh` 145 项、`app` 61 项全部通过，`npm run build` 通过，已打包 `app/target/rmb-app.jar`。开发库（8081）接口级端到端走查覆盖：直报填报 → 提交 → 申请人访问审批接口 403 → 财务审批工作台待办（financeApproval）→ 空意见 400 → 批准 → 报销单「已认账」→ 补付安排声明 → 流水导入 → 自动匹配净额 800 → 报销单「已结清」、待办与待匹配队列清零；重复办理 404。浏览器走查（E1001/E1002 真实登录）覆盖：E1001 侧栏无「报销审批」、直链显示「无权限」与返回首页；E1002 侧栏出现「报销审批」，工作台正确展示待办（申请人、事由、归属、金额、轮次、职责标签、提交时间）；批准弹层展示申请快照与认账说明，空意见就地报错，批准后提示「已批准，报销单认账并形成补付安排」且待办减一；驳回弹层展示草稿回退说明，空意见就地报错，驳回后提示「已驳回，报销单退回草稿可修订」、列表转空态；服务端复核：被驳回单回草稿且保留原因、被批准单「已认账」、审批待办清零。控制台无本次走查产生的报错。布局修复后重新打包复验（2 条待办）：页面无横向溢出，表格滑到最右时操作列仍固定可见，点「批准」正常打开弹层并可取消。
- **遗留**：审批工作台的窄视口溢出已于 2026-11-21 修复并复验：约 1220px 视口下页面不再横向溢出（`document.scrollWidth = clientWidth`），表宽 1332 在 909 宽卡片内滚动，操作列 sticky 固定在右侧、批准/驳回可正常打开弹层；其余列表页是否有同类溢出留待步骤 13 统一检查。

### 步骤 12：备用金结清

- **可见结果**：员工或财务可按实际往来余额办理退款、认账后差额补付与零余额平账，借款经济结清。
- **范围**：UC-01-03 主流程与 V1、V2、V3；结清入口与办理页面。
- **不在范围**：结清期间的并发与重复发起处置（§8 待裁决）；凭证回写与法律关闭（UC3）。
- **验收**：余额方向分流正确、退款允许尚未提交报销单、补付以认账事实为依据、结清后不再允许收付登记。
- **前确认项**：Q3。
- **状态**：2026-11-21 完成；补付方向（V2）的页面级走查待补（备用金填报路径已在步骤 10 联通，具备形成负余额的条件，走查列入步骤 13 遗留清单）。
  - spec / design：UC-01-03 旅程覆盖声明同步为全额退款、V1、V2、V3 均由 `UC0103AdvanceSettlementAcceptanceTest` 覆盖；余额方向分流、退款不需已提交报销单、补付与平账由认账转入等口径沿用 REV-EXP-15、REV-EXP-15A，未新增需求。
  - domain：`AdvanceSettlementService.initiateRefund` 按实际往来余额形成退款安排（未放款、已经济结清或余额非正即拒绝）；退款安排对方账号取生效方案的收款账户，供流水按对方账号取数；`ExpenseAuthorizationTransactionService` 登记退款/补付并受放款状态与余额方向守卫；`FundArrangementDAO.findRefundBySource` 与 `ReimbursementOrderDAO.findEffectiveBySourceApplication` 支撑结清页与补付登记定位；权限目录新增 `authorder:settleAdvance`、`settleAdvanceAny`（报销经办取得前者，费用审批人兼得两者）；UC-01-03 验收测试 4 项。
  - app：`AdvanceSettlementController`（清单按 `settleAdvanceAny` 收窄范围、退款发起、本人声明、公司收款资料取部署配置、申请人 `ApplicantRef` 解析为工号展示）；`FundConfirmationController` 在匹配成立后先登记退款/补付、再登记首次放款，避免顺序颠倒；`AdvanceSettlementControllerTest` 2 项。
  - ui：新增「备用金结清」菜单与页面（余额与方向、借款状态、退款/补付安排进度、本人标识；发起退款弹层含借款员工、公务事由、退款金额、收款公司与账号、网银提示，财务代发起另附提示；声明弹层可填网银凭证号；无待办时操作列为空）。
- **验收记录**：2026-11-21 `app` 68 项、`npm run build` 全部通过并打包 `app/target/rmb-app.jar`；domain 147 项于 2026-11-22 用迁移前 HEAD 编译器复跑全部通过（方法见遗留）。浏览器走查（开发免密快捷登录切换 E1001/E1002）覆盖：E1001 结清页显示本人标识与工号、余额 +1,000.00 CNY、方向「员工需退款给公司」、借款状态「已放款」；发起退款弹层展示借款员工/公务事由/退款金额/收款公司与账号/网银提示，确认后安排转「待办理」出现「声明已办理」；声明弹层展示金额与收款资料、可填凭证号，提交后安排转「已办理，待匹配」、操作转「待出纳匹配」；E1002 资金办理「待匹配」可见该退款安排及声明记录（声明人、时间、凭证号），自动匹配净额 1,000.00 CNY 成立后进入「已匹配」；结清页往来余额归 0.00 CNY、方向「两清」、借款状态「经济结清」、安排「已匹配」、操作列无动作；接口复核 `status=settled`、`direction=square`、`canInitiateRefund/canDeclareRefund=false`，结清后再登记由领域守卫拒绝（UC-01-03 验收测试覆盖）。走查发现并修复申请人列显示员工档案主键而非工号的问题（`AdvanceSettlementController` 解析 `ApplicantRef` → `Employee`），并补控制层断言。
- **遗留**：
  - 补付方向（V2）的页面级走查未执行：备用金填报路径已联通，条件已具备；领域验收（UC-01-03 V2）与 `FundConfirmationControllerTest` 已覆盖认账形成补付安排与匹配登记结清，页面走查列入步骤 13 遗留清单。
  - 结清页在约 1440 宽视口下需表内横向滚动（`scroll={{ x: 'max-content' }}`，操作列固定右侧），与其余列表页一并留待步骤 13 统一检查。
  - 走查工具：新增开发免密快捷登录（`/api/auth/dev/*`，仅 `!prod` 且 `app.dev.quick-login` 开启，口令规则与首次改密不变），走查不再需要手动输入口令；正式环境不受影响。
  - domain 构建与 lang-edl 迁移的衔接：lang-edl 工作区正在把实体 `signal` 声明迁移为 `event`（2026-11-21 22:26 起的本地编译器构建不再接受 `signal`，运行时模型已随迁改写），本工程模型尚未迁移。过渡期复跑 domain 的方法：`git archive HEAD` 把 lang-edl-v5 迁移前提交导出到临时目录构建 cli（`mvn package -DskipTests`），再以 `COMPILER=<该 jar> EDL_RUNTIME_DIR=<临时目录>/edl-runtime` 运行 `domain/build.sh`，2026-11-22 以此复跑 147 项全通过。lang-edl 迁移提交后统一迁移本工程实体事件声明并切回默认编译器。（2026-11-23 勘误：`domain/build.sh` 已改为直接索引依赖 jar 内嵌的运行时模型，不再接受 `EDL_RUNTIME_DIR`，本工程只生成 `rmb/**`；上述过渡方法仅适用于当时的构建脚本。）

### 步骤 13：完整流程 UI 回归

- **可见结果**：以 spec 的两条旅程样本在界面上完整走通「账号开通 → 授权 → 授权申请 → 票据 → 报销 → 资金 → 结清」，并补齐应用层自动化测试缺口；另以**一条端到端全链 case** 从头到尾跑通借款到结清（2026-11-22 确认）。
- **范围**：旅程样本回归、权限矩阵走查（各角色可见与可做）、失败路径抽样；端到端全链 case：建档授权 → 备用金申请 → 审批 → 放款 → 消费/收票 → 报销冲备用金 → 审批认账 → 余额方向分流 → 退款/补付 → 匹配 → 经济结清。前置为步骤 10 的备用金填报路径与已裁决改造（任务驱动审批工作台、删除声明凭证号、UI 溢出与退款声明门禁、退款安排入口）。
- **活动图先行**：端到端正常路径活动图以 **spec 已确认用例**为依据绘制（不按现有功能反推，避免把实现缺陷固化为正常流程），review 通过后作为 case 与差距清单的蓝图，再与实现对照、差距即待修项；仅正常场景，变体与失败路径仍由自动化验收承担。
- **测试用库**：全新种子库（空列表、`DEV-INV-0001` 未占用）。M1–M7 演示产物（`app/data/demo`、`demo-db`、旧轮次归档与日志）已于 2026-11-23 按用户要求清理，仅保留最后两轮走查证据（`app/data/walkthrough`、`walk2db`）与两份 slide。
- **节奏**：剩余任务（步骤 10 备用金填报路径、已裁决改造、步骤 13/14）**批量一次完成**，不再逐步骤停等人工确认——现行步骤过于局部化，难以保证端到端一致（2026-11-22 用户裁决，取代此前「保留一步一确认」）。domain 回照与自动化测试仍随每次变更执行；统一验收门为「端到端正常路径活动图 review + 全新种子库全链 case 走查」。
- **不在范围**：新建尚未确认的需求；以单条 happy-path 替代变体/失败路径的自动化验收。
- **验收**：全链 case 每步可观察结果与 spec 一致；两条旅程样本、权限矩阵与失败抽样通过；遗留 TODO 清单成文。
- **状态**：2026-11-23 统一验收门达成——两张端到端正常路径活动图（直报、备用金多次冲账）review 通过；全新种子库两条全链 case 走查通过（case1 14 步、26 张截图；case2 24 步、44 张截图），走查中发现并修复审批视图缺陷 O1 后重跑复验；回归 `domain/build.sh` 147 项、`app` 77 项全绿。权限矩阵走查与失败路径抽样未执行，本步不宣称这两项通过，连同其余缺口见遗留清单。
- **验收记录**：[walkthrough-evidence.md](step13-review/walkthrough-evidence.md)（逐节点截图对照、非 UI 步骤说明与观察项）；审阅 deck：[直报](step13-review/deck/s13-direct-reimbursement.pdf)、[备用金多次冲账](step13-review/deck/s13-advance-multi-settlement.pdf)。
- **遗留**：[步骤 13 遗留清单](step13-review/outstanding-items.md)（可用性、验证缺口、待裁决与工程事项，含已核销项）。

### 步骤 14：部署落地

- **可见结果**：`deploy/` 提供 docker-compose（mysql8 + app 单 jar）与 DDL，生产配置下完成一次启动验收。
- **范围**：compose、DDL、环境变量注入、`hbm2ddl=validate` 验证、前端产物构建脚本化。
- **不在范围**：CI/CD 流水线、监控与备份（后续另议）。
- **验收**：容器内单进程服务 SPA 与 API；连接 MySQL 8 完成登录与一条业务闭环；无明文凭据入库入仓。

## 5. 追溯

| 计划依据 | 来源 |
|---|---|
| 工程形态、分层、API 与鉴权契约 | [application-architecture.md](application-architecture.md) §3–§7 |
| 模块依赖与跨模块编排纪律 | [00-architecture §3](../domain/design/modules/00-architecture/00-architecture.md) |
| domain 合理性与依赖方向判断纪律 | 根目录 `AGENTS.md` 研发主链与核心原则 3、本计划 §2.3 |
| 员工管理恢复（建档、档案维护、离职联动） | [REV-ORG-03](../domain/doc/decisions/2026-11-19-restore-employee-management.md)、[module-11 README](../domain/spec/modules/module-11-organization/README.md)、步骤 3.5 |
| 员工建档联动开通账号（一次性临时密码、同成败） | [REV-ORG-04](../domain/doc/decisions/2026-11-19-auto-provision-account-on-onboarding.md)、UC-11-01 步骤 3–5 / V7 / V8、UC-12-02 流程 G |
| 离职终止覆盖绑定账号与同工号未绑定账号 | [REV-ORG-06](../domain/doc/decisions/2026-11-19-resign-terminates-auto-provisioned-account.md)、UC-11-02 步骤 2 / §7 |
| 账号「终止」终态（离职联动、不可启用） | [REV-AC-09](../domain/doc/decisions/2026-11-19-resigned-account-terminated.md)、UC-12-02 流程 F / V6 / V10、UC-11-02 |
| 组织树、汇报关系与责任人查询不建 | [REV-ORG-01D](../domain/doc/decisions/2026-11-15-workflow-owned-assignee-query.md)、REV-ORG-03 第 1、6 点 |
| 流程责任人查询约定 | [workflow-integration.md](../domain/spec/cross-cutting/workflow-integration.md) |
| 各步骤验收范围 | 各用例 UC-01-01/02/03、UC-02-01/02、UC-12-01/02/03、UC-13-01/02、UC-16-01 |
