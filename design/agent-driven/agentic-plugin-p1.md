# RMB 应用插件 P1 · 组织管理与访问控制只读接入

2026-12-13 · 实施记录。本文的 P1 属于 [RMB 应用插件](../../agentic-plugin/README.md)。管理数据授权与只读边界已按本文落地，验证结果见 §6。

## 1. 目标与范围

管理员可以在 DSH 里查询员工、流程职责和授权角色。例如，先查同名员工，再按工号打开其中一人的档案。文字会话返回查询摘要，交互会话还可以在当前业务面板打开对应 View。两种方式均不改变业务数据。

沿用一个 npm 包 `dsh-rmb-edl`、一个 Application `rmb_edl` 和现有 SDK 0.1.0。每个新增界面对应一个纯查询工具和一个打开界面的工具。

| Capability | Query | View | Form | 本阶段工作 |
| --- | ---: | ---: | ---: | --- |
| `rmb_advance` | 2 | 2 | 1 | 回归已有备用金功能 |
| `rmb_organization` | 3 | 3 | 0 | 员工列表、**员工详情**、流程职责列表 |
| `rmb_accessctl` | 2 | 2 | 0 | 角色列表、角色详情 |
| 合计 | 7 | 7 | 1 | 新增 5 个 Query、5 个 View、5 个 GET 端点 |

P1 不提供员工建档、修改、离职、账号维护、密码重置、角色授权、成员调整或职责指定。新增能力不注册 Form、Action、会话写工具或测试写开关。已有备用金表单仍按[会话只读与确定性界面写边界](../../domain/doc/decisions/2026-12-11-agent-ui-write-boundary.md)办理。

实施范围限定在 `rmb-edl`。不修改 `agentic-ui` 仓库、SDK、宿主源码或宿主运行副本。超出现有契约的交互按 §7 另提任务。

## 2. 界面与工具

| 业务界面 | Query 工具 | 打开界面的工具 | SDK Surface ID |
| --- | --- | --- | --- |
| 员工列表 | `rmb_employees` | `rmb_ui_organization_employee_list` | `rmb.organization.employee.list` |
| 员工详情 | `rmb_employee` | `rmb_ui_organization_employee_detail` | `rmb.organization.employee.detail` |
| 流程职责列表 | `rmb_duties` | `rmb_ui_organization_duty_list` | `rmb.organization.duty.list` |
| 角色列表 | `rmb_roles` | `rmb_ui_accessctl_role_list` | `rmb.accessctl.role.list` |
| 角色详情 | `rmb_role` | `rmb_ui_accessctl_role_detail` | `rmb.accessctl.role.detail` |

每行两个工具共享同一 Resolver 实例。Query 省略 `surface`，打开工具声明 `kind: 'view'`。Resolver 输出、View 数据和 Renderer 共用同一份 schema。按 Capability ID 分组导出 Renderer，界面和组件 ID 使用同一登记值。模型只接收 `toAgent()` 的摘要。导航发出后，按宿主回执判定界面是否已呈现。

### 2.1 员工列表与详情

按 [UC-11-01 员工入职与账号开通](../../domain/spec/modules/module-11-organization/use-cases/UC-11-01-员工入职与账号开通.md) 和 [UC-11-02 员工离职与账号停用](../../domain/spec/modules/module-11-organization/use-cases/UC-11-02-员工离职与账号停用.md) 展示档案事实。离职员工保留可查。

| 用户操作 | 工具及约束 | 可见结果 |
| --- | --- | --- |
| “查一下姓张的在职员工” | 员工列表按姓名包含和在职状态筛选 | 显示工号、姓名、状态、账号是否绑定，以及当前页和总数 |
| “打开张三的档案” | 先定位员工。重名时列出候选工号，等用户选定。无匹配时说明未找到 | 不自动选第一人，不以姓名拼详情地址 |
| “打开工号 E1001 的员工详情” | 调用 `rmb_ui_organization_employee_detail({"employeeId":"E1001"})` | 当前面板显示该员工的只读详情 |
| “这位员工可选哪些费用归属” | 已明确工号时调用 `rmb_employee` 重新读取；目标有歧义时先澄清 | 依据后端返回的可选范围作答，不推断所属部门或可用预算 |

详情必须按工号独立读取。工号为非空字符串，保留前导零。后端返回的工号与请求不符时拒绝展示。列表里有记录也要重新校验权限，不把列表行、登录账号、数据库主键或会话缓存当作员工详情。

**员工详情 View 的拟议布局与字段**

| 区域 | 助手接口字段 | 展示规则 |
| --- | --- | --- |
| 档案标题 | `name`、`employeeId`、`status` | 姓名、工号、在职或离职。状态来自员工档案 |
| 账号关联 | `accountBound` | 显示已绑定或未绑定。账号绑定与账号启停状态分开，不能据此推断账号可登录 |
| 可选费用归属 | `costCenters[]` 的 `code`、`name` | 按外部目录返回的可选范围展示。空数组显示“暂无可选费用归属”，查询失败单独提示 |
| 读取时间 | `asOf` | 标明本次读取的时间，避免把历史画面当成实时状态 |

P1 建议只显示账号绑定状态，不下发绑定账号标识、收款账号、收款户名、密码、令牌或完整 Web DTO。详情工具摘要保留工号、姓名、在职状态、绑定状态和费用归属代码及名称。列表只返回当前页摘要，不批量读取个人费用归属。页面不提供任何编辑或办理按钮。

已知工号可直接打开详情。若用户想从列表继续查看，P1 通过会话指定工号，不依赖列表行点击导航。验收时分别覆盖直接打开、按姓名定位后打开两条路径。

### 2.2 流程职责列表

依据 [UC-11-05 流程职责配置](../../domain/spec/modules/module-11-organization/use-cases/UC-11-05-流程职责配置.md)，按代码声明的职责目录展示全部条目。每项含 `code`、`label`、`assigneeEmployeeId`、`assigneeName`、`assignedAt`。未指定时后三项为空，显示“未指定”，不从角色成员推断候选人。

查询“当前出纳是谁”返回当前指定结果。不能据此断言被指定人已拥有付款权限，或某个既有在办任务已改派。职责查询权也不自动授予查看员工详情的权限。

### 2.3 角色列表与详情

依据 [UC-12-01 角色与权限配置](../../domain/spec/modules/module-12-access-control/use-cases/UC-12-01-角色与权限配置.md)，角色列表按角色码或名称包含筛选，按角色码排序，保留停用角色。列表显示 `code`、`name`、`status`。查询名称命中多个角色时请用户选定角色码。

详情按 `code` 重新查询，分开展示角色状态、授权配置和成员账号。授权项包含 `resourceCode`、`resourceName`、`actionCode`、`actionName`、`status`，按资源码和动作码排序。成员按账号标识展示，允许没有成员或没有授权。模型摘要提供角色状态、授权项及成员数，完整成员标识仅在授权界面展示。

角色与授权项各自可能为 `active` 或 `disabled`。启用的授权项不能单独证明某账号当前具备有效权限。员工详情不返回绑定账号标识，跨能力提问时禁止把工号当作账号标识进行关联。若现有事实不能证明某员工是否拥有某角色，应明确说明限制。

## 3. 助手通道与共享查询

下表端点已接入助手通道。统一使用 `GET /api/agent` 前缀，Bearer Token 由插件服务端提供。管理读取资格与表中的业务权限必须同时满足。

| 路径 | 参数 | 业务权限 | 结果 |
| --- | --- | --- | --- |
| `/organization/employees` | 可选 `employeeId`、`name`、`status`、`page`、`size` | `organization:manageEmployee` | 员工摘要分页 |
| `/organization/employees/{employeeId}` | 必填工号，路径段编码 | `organization:manageEmployee` | 单份员工详情 |
| `/organization/duties` | 无 | `duty:configureDuty` | 全部职责及指定结果 |
| `/accessctl/roles` | 可选 `info`、`page`、`size` | `accessctl:configure` | 角色摘要分页 |
| `/accessctl/roles/{code}` | 必填角色码，路径段编码 | `accessctl:configure` | 角色、授权项、成员 |

分页从 0 开始，默认每页 20 条，最多 100 条，返回 `asOf, page, size, total, items`。工号精确筛选，姓名包含筛选，状态可选 `onjob` 或 `resigned`。职责列表返回 `asOf, total, items`。单条详情分别返回 `{asOf, employee}` 和 `{asOf, role}`。界面按业务名称呈现状态，翻页和重新查询均通过会话工具发起。

遵循[应用架构](../application-architecture.md)的通道划分，Web 与助手服务各自持有 Controller 和输出 DTO。已在 `app/core` 提取 `EmployeeQuery`、`DutyQuery`、`RoleQuery`，共享过滤、排序、分页和详情查找逻辑，保持现有 Web API 响应兼容。助手侧使用只读事务和独立 Facts 白名单，避免先返回完整数据再靠前端隐藏。

核对现有实现时以 [EmployeeAdminController](../../app/web/server/src/main/java/rmb/app/organization/EmployeeAdminController.java)、[DutyConfigurationController](../../app/web/server/src/main/java/rmb/app/organization/DutyConfigurationController.java) 和 [RoleAdminController](../../app/web/server/src/main/java/rmb/app/accessctl/RoleAdminController.java) 为查询语义参考。插件只调用助手通道，不转用 Web Cookie。

| 情况 | 处理 |
| --- | --- |
| 查询无匹配 | 返回空列表与总数，保留筛选条件 |
| 工号或角色码无效 | 参数校验拒绝，不扩大为无条件查询 |
| 已授权但对象不存在 | 返回 404 和 `EMPLOYEE_NOT_FOUND` 或 `ROLE_NOT_FOUND` |
| 令牌无效、过期、撤销或账号失效 | 返回 401，停止本次查询，提示重新认证 |
| 缺少 Scope、账号权限或尚待首改 | 返回 403，不附带受限记录或泄露目标是否存在 |
| 后端异常或返回值不匹配 | 明确提示读取失败，不以空列表代替，也不把旧详情当作新目标的结果 |

## 4. 身份与管理数据授权

### 4.1 沿用现有身份事实

[REV-AC-10](../../domain/doc/decisions/2026-12-02-admin-management-only-bootstrap.md) 和 [REV-AC-12](../../domain/doc/decisions/2026-12-02-accountability-ref.md) 允许管理账号没有员工身份。[MeController](../../app/agent/server/src/main/java/rmb/agent/channel/MeController.java) 可返回空员工字段。[插件接入](../../agentic-plugin/src/services/api.ts)按能力分别校验账号和员工身份。

- `connectAccount(actorId)` 核对宿主操作者、可信实例配置、令牌账号及基础读取资格。员工身份可空，不接受模型或浏览器指定调用账号。
- `connectEmployee(actorId)` 在上述基础上要求员工身份。备用金查询、表单读取和保存动作全部走此路径。管理账号不能因此获得员工业务权限。
- 两个管理能力共用账号接入。每个请求仍由 [AuthInterceptor](../../app/agent/server/src/main/java/rmb/agent/channel/AuthInterceptor.java) 复核账号状态、Scope 及 RBAC。禁止按账号名特判，禁止用工具是否可见替代端点授权。

### 4.2 已采用：管理读取 Scope

[原通道计划](plan.md)把管理功能留在页面通道，[现有应用架构](../application-architecture.md)限定助手读取本人数据。跨员工管理查询扩展了数据可见范围，因此独立登记管理读取边界。

**新增 `management.read`，由签发人显式选择。** 管理读取令牌包含 `read` 和 `management.read`。基础 `/me` 沿用 `read`，五个新端点要求 `management.read` 及各自业务权限。签发端校验组合，管理读取不隐含 `propose` 或 `confirm`。旧令牌不自动扩权。普通员工即使有该 Scope 也不能越过 RBAC。

已同步调整 `AgentScopes`、Web 签发策略与校验、助手接入页选项及说明、助手端点门禁与测试。继续使用现有 Token 存储、有效期、撤销及审计机制。

### 4.3 DSH 联调隔离

员工与管理员使用独立实例、DSH Profile、会话存储、工作区、端口和业务令牌，安装同一插件包。[单人演示实例配置与预检](../../agentic-plugin/README.md#单人演示实例的身份配置)区分宿主操作者和令牌对应的业务账号。会话测试从演示宿主独立读取操作者，覆盖配置错误时零业务请求、映射正确后按权限读取的两条路径。此方式不提供共享多人环境的身份隔离。

## 5. 工程组织与实施顺序

沿用[插件目录约定](../../agentic-plugin/README.md)。两个新能力均包含 `capability.ts`、`schema.ts`、`resolvers.ts`、`service.ts` 和 `renderers.tsx`。只读组件按下列目录放置。

```text
agentic-plugin/src/
├── application.ts
├── renderers.tsx
├── services/                         API、账号与员工身份、错误转换
├── adapters/                         界面登记与 SDK 契约适配
├── components/                       共享面板、表格、状态和空态
└── capabilities/
    ├── advance/                      保持已有工具与界面 ID
    ├── organization/views/
    │   ├── EmployeeList.tsx
    │   ├── EmployeeDetail.tsx
    │   └── DutyList.tsx
    └── accessctl/views/
        ├── RoleList.tsx
        └── RoleDetail.tsx
```

1. **授权与查询**。确认 §4.2，核对五项查询的数据范围。提取共享查询并回归 Web 端点，增加助手只读端点及权限测试。预计无需变更 EDL。
2. **界面登记**。先在 [surfaces.mjs](../../app/agent/dsh/lib/workspace/surfaces.mjs) 登记 §2 的五个界面。沿用不带 `rmb.` 前缀的源登记 ID，由适配器生成 SDK ID。旧工作台会枚举登记项，需按宿主支持范围过滤，防止发布尚无对应旧版界面的导航工具。
3. **同步契约**。扩展 [api.mjs](../../app/agent/dsh/lib/api.mjs) 和 [sync.mjs](../../agentic-plugin/scripts/sync.mjs)，按能力生成 `vendor/organization.ts`、`vendor/accessctl.ts`，保留备用金快照和客户端一致性检查。参数、工具描述与界面标识从登记派生，禁止手改生成快照。
4. **实现插件**。拆分身份接入，先接通员工列表与详情，再接入职责列表、角色列表及详情。在应用和浏览器两个入口分别注册能力与 Renderer。测试分别放在 `test/capabilities/organization/` 与 `test/capabilities/accessctl/`，补充身份和会话集成测试。
5. **验收**。执行相关 Java 测试、插件 `npm test`、`npm run test:session`、`npm pack` 和独立目录构建。将安装包放入隔离 DSH，核对浏览器实际呈现、导航回执、后端审计和权限拒绝。区分业务桩测试与真实联调结果。

## 6. P1 验收清单

下表列出验收目标。自动化测试和真实浏览器走查的范围见 §6.1。

| 编号 | 场景 | 可观察的预期结果 |
| --- | --- | --- |
| P1-01 | 安装与会话过滤 | 同一应用只登记一次，三个 Capability，文字会话仅提供 7 个 RMB Query，交互会话另有 7 个 View 和 1 个 Form，普通会话无 RMB 工具 |
| P1-02 | 管理账号无员工绑定 | 具备管理读取资格及相应 RBAC 时可读管理数据；不能申请备用金 |
| P1-03 | 员工列表 | 工号、姓名、在职、离职、空结果、翻页和总数符合授权查询结果 |
| P1-04 | 按工号打开员工详情 | 对照真实档案核对姓名、工号、状态、绑定状态、费用归属和读取时间；通过会话再次查询时重新取数 |
| P1-05 | 从姓名定位员工 | 同名先选工号，未选前不打开详情；选定后只显示目标员工；保留工号前导零 |
| P1-06 | 员工详情边界 | 未绑定、离职、空费用归属分别正确呈现。不存在时提示未找到，工号不匹配时拒绝展示 |
| P1-07 | 流程职责 | 已指定与未指定均可见。仅有职责配置权限者不能据此打开员工档案 |
| P1-08 | 角色列表 | 按角色码或名称筛选，包含停用角色，分页与排序正确 |
| P1-09 | 角色详情 | 角色状态、授权状态和成员分别展示，空授权或空成员可读。不能由角色配置推断账号实际权限 |
| P1-10 | 权限与身份隔离 | 普通员工、缺少对应业务权限、旧令牌未获管理读取资格、操作者与配置不符均无法取得受限数据 |
| P1-11 | 动态失效 | 列表查询后撤销令牌或收回权限，再请求详情必须失败。验证过期、停用、终止及待首改分支 |
| P1-12 | 敏感数据与只读性 | API、模型摘要、浏览器和日志无收款资料、凭证及原始令牌。管理导航和查询不调用业务写端点 |
| P1-13 | 应用回归 | 原员工实例仍能查询和打开备用金表单；采用建议不建单，业务桩下员工点击保存只建一份草稿 |
| P1-14 | 分发与兼容 | 目录可独立构建，实际安装包可渲染五个新增 View；旧工作台不注册不可用入口；框架无改动 |

### 6.1 本轮验证结果

| 验证 | 结果 |
| --- | --- |
| EDL 领域构建 | 前次实施时 163 项通过。本次复查未改领域代码，使用本仓库已安装的领域包 |
| Web UI 生产构建 | 通过 |
| 根级 Maven | 完整打包通过。补充权限回归后再跑测试，Web 104 项、助手 44 项通过，含撤销令牌、收回角色、账号状态变更和超大页码 |
| 旧 DSH 工作台 | 类型检查及 113 项测试通过 |
| 插件单元测试 | 19 项通过 |
| 工作台会话集成测试 | 2 项通过。使用真实演示宿主身份和模拟业务 API，覆盖操作者错配、五个管理 View、会话隔离与备用金表单 |
| npm 打包 | 通过，`dsh-rmb-edl-0.1.0.tgz` 含 10 个文件 |
| 独立目录离线安装 | 通过，临时副本使用 frozen lockfile 离线安装并复跑 19 项测试与打包 |
| 已安装包预检 | 两个实例分别通过。管理员实例误用业务账号作为操作者时预检失败，保持同一令牌、修正操作者后通过 |
| DSH 浏览器联调 | 使用隔离测试库、原管理令牌及 DSH 中的 DeepSeek 配置。管理员交互会话中五个管理 View 均正常显示 |

浏览器首问「系统中有哪些员工」，回答和员工列表均返回 2 名测试员工。继续打开员工详情、角色列表、角色详情、流程职责列表并返回员工列表。六轮对话的助手通道审计共 22 次 GET，均返回 200。员工实例按原授权拒绝管理查询，管理账号未关联员工，无法打开备用金表单。

首轮模型曾建议点击列表行。已在界面登记中明确列表只读，打开详情需在会话中指定工号或角色码。更新安装包并重启后，再用原问题验证，回答和界面仍返回同一份名单，模型提示提供完整工号。此次审计另有 4 次 GET，均返回 200。本轮未修改 `agentic-ui` 框架，列表行直接导航的需求见 F2。

## 7. 另提的框架任务候选

下列候选只记录需求边界，尚未在框架工程立项。若要求这些能力，应分别创建 `agentic-ui` 任务，不在 RMB 插件里增加自定义工作台、私有宿主路由或框架补丁。

| 候选 | 框架增强目标 | P1 的处理 |
| --- | --- | --- |
| F1 | 宿主提供真实操作者身份，按身份动态过滤能力、工具与界面 | 独立单人实例联调，业务服务逐请求授权；未授权工具名称可能仍可见 |
| F2 | Renderer 可以通过宿主直接打开其他 View、翻页或刷新 | 用户在会话指定工号、角色码或页码，再调用对应工具 |
| F3 | 恢复只读 View 时复核授权，权限失效后清理旧快照 | 每次新查询重新鉴权。已展示的历史快照不能保证在撤权时即时消失 |
