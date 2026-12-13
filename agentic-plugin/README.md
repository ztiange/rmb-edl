# RMB 报销与资金管理插件

应用 `rmb_edl` · SDK 0.1.0 · npm 包 `dsh-rmb-edl`。

当前提供四个 Capability。

| Capability | 查询 | View | Form | 范围 |
| --- | ---: | ---: | ---: | --- |
| `rmb_advance` | 2 | 2 | 1 | 本人备用金申请查询、申请表单和草稿保存 |
| `rmb_organization` | 3 | 3 | 0 | 员工列表、员工详情、流程职责列表 |
| `rmb_accessctl` | 2 | 2 | 0 | 角色列表、角色详情 |
| `rmb_query` | 2 | 0 | 0 | 泛化查询：rmb_describe 概念目录 + rmb_query 只读 GraphQL |

备用金验证 UC-01-01 的申请填报与草稿保存。组织与访问控制 P1 只读，不提供建档、离职、账号维护、角色授权或职责指定。提交审批、修改已有草稿、审批及放款仍使用现有系统。

泛化查询（TECH-20261213-01）回答跨概念组合问题（员工↔角色↔授权项、职责），走助手通道
`/api/agent/graphql`；授权由后端按查询可见性矩阵逐关系判定，角色分配含停用并标注状态
（REV-QUERY-02）。查询工具不注册界面与写通道。

## 代码组织

一个 npm 包提供一个 Application。每个 Capability 在 `src/capabilities/` 下拥有独立目录。

```text
src/
├── application.ts                    组装 Application 和已启用的 Capability
├── renderers.tsx                     按 Capability ID 注册浏览器组件
├── services/                         API 客户端接入、身份校验、错误转换
├── adapters/                         将原工作台的界面和字段登记转换为 SDK 契约
├── components/BusinessPanel.tsx       通用业务面板
└── capabilities/
    ├── advance/                      申请查询、列表、详情、表单与草稿保存
    ├── organization/                 员工查询与 View、流程职责查询与 View
    └── accessctl/                    角色查询与 View
test/
├── capabilities/advance/             备用金测试和模拟 API
├── capabilities/organization/        员工与职责只读测试
├── capabilities/accessctl/           角色只读测试
└── session.mjs                       工作台会话集成测试
```

扩展时先在原工作台登记界面，再通过 `scripts/sync.mjs` 导出对应快照。在新能力目录中实现工具和 Renderer，分别接入两个应用入口。组件只依赖浏览器代码及共享契约，令牌和 API 调用保留在服务端。管理 View 不注册 Form、Action 或写工具。当前未接入管理写操作、待办、报销填报、票据、审批、资金执行或流水核对。

## 独立构建

本目录可单独复制。使用 Node.js 22.18+ 和 pnpm，SDK 已放在 vendor 中。

```sh
pnpm install --frozen-lockfile
npm test
npm pack
```

`npm test` 执行登记校验、类型检查、SDK 构建及本机 HTTP 业务桩测试。仅构建使用 `npm run build`。安装产物为 `dsh-rmb-edl-0.1.0.tgz`，包含 Host、Client、Application、Renderers 和 Cordis 配置。业务 API 服务和 DSH 工作台由部署环境提供。

如有对应版本的 Agentic UI 宿主源码，可额外运行会话测试。它使用真实框架运行时、测试宿主和模拟业务 API，不依赖模型或真实令牌。

```sh
AGENTIC_UI_ROOT="$HOME/Projects/agentic-ui" npm run test:session
```

## 接入 DSH

使用已构建的 `dsh-agenticui-workspace`，需支持 `agenticUI.registerApplication` 和 `registerRenderers`。仓库根目录旧版 `agenticui/` 演示不提供这组 SDK 接口。不要在同一个 profile 中同时加载旧 RMB 专用工作台，也不要在宿主清单重复登记本应用。

单人实例由部署方在 DSH 服务端设置以下环境变量。不要将令牌写入项目、聊天或浏览器配置。

| 变量 | 说明 |
|---|---|
| RMB_AGENT_BASE | 助手通道的可信地址，默认 http://127.0.0.1:8082 |
| RMB_AGENT_TOKEN | 员工在 Web 的「助手接入」签发。本人查询需 read，备用金保存还需 propose，管理只读查询还需 management.read |
| RMB_AGENT_ACCOUNT | 必填，令牌对应的业务账号，必须与 /api/agent/me 的 accountId 一致 |
| RMB_DSH_ACTOR | 可信宿主 actorId，缺省与业务账号同名。独立演示宿主默认 E1001，只可用于隔离测试 |

`management.read` 不隐含 `propose` 或 `confirm`。管理员仍须具备对应 RBAC 权限，员工端点也不会因为账号只有管理读取资格而开放。每次读写复核操作者与业务账号，业务权限由后端校验。宿主使用固定演示身份时不可作为共享多用户服务。过期或撤销后重新签发并重启。应用不会请求 confirm 权限。

### 单人演示实例的身份配置

当前 `workspace/dsh` 通过 `createDemoDomain().identity()` 提供固定操作者。插件先校验操作者，再向助手通道的 `/api/agent/me` 核对令牌账号。两个配置值可以不同。下表仅适用于本机隔离测试，两个实例必须分开配置 DSH_HOME、工作区、端口和业务令牌。

| 实例 | RMB_DSH_ACTOR | RMB_AGENT_ACCOUNT | 令牌范围 | 预检工具 |
|---|---|---|---|---|
| 管理员 | E1001 | admin | read,management.read | rmb_employees |
| 员工 | E1001 | E1001 | read,propose | rmb_applications |

若将管理员实例的 `RMB_DSH_ACTOR` 配成 `admin`，插件会在请求 RMB 前拒绝调用。此时检查宿主身份和该实例的映射即可，无需重签令牌。共享部署必须由可信宿主提供真实操作者身份，禁止套用此表。

以下命令在插件目录执行，假定已配置服务端环境变量，且宿主的 workspace/dsh 已构建。使用临时 profile，不更改常用配置。

```sh
(
  set -e
  export AGENTIC_UI_ROOT="$HOME/Projects/agentic-ui"
  export DSH_HOME="$(mktemp -d)"
  export AGENTICUI_WORKSPACE="$DSH_HOME/work"
  mkdir -p "$AGENTICUI_WORKSPACE"
  dsh --profile rmb-test --from-default-profile web --dump-config >/dev/null
  dsh plugin --profile rmb-test add "link:$AGENTIC_UI_ROOT/workspace/dsh" "$PWD/dsh-rmb-edl-0.1.0.tgz"
  # 演示管理员实例。员工实例改用 rmb_applications。
  npm run check:dsh -- rmb-test rmb_employees
  dsh --profile rmb-test --host 127.0.0.1 --port 0 --no-open
)
```

预检从该 profile 加载已安装的演示宿主和 RMB 插件，使用宿主身份执行一次真实只读查询。成功时不输出业务记录或令牌。只配置了角色或职责读取权限的实例可分别用 `rmb_roles` 或 `rmb_duties`。预检不调用模型，浏览器仍需在新会话中确认实际回答和界面。例如在管理员会话中问「系统中有哪些员工」，再指定完整工号打开员工详情。

先打开 DSH 打印的本机认证链接，再访问同源的 `/?agentic=1`。用自然语言调用需要宿主已配置可用模型。交互视图可以说「新建一笔备用金申请，上海客户会议，3500.50 元」。仅文字会话只提供查询工具。

| 会话请求 | 工具 |
|---|---|
| 查我的备用金申请 | rmb_applications |
| 打开我的申请列表 | rmb_ui_application_list |
| 查询或打开编号 1 的申请 | rmb_application 或 rmb_ui_application_detail，参数 `{"applicationId":1}` |
| 新建申请并建议事由和金额 | rmb_ui_application_new，参数 `{"draft":{"purpose":"上海客户会议","amount":"3500.50"}}` |
| 按姓名或状态筛选员工 | rmb_employees，参数如 `{"name":"张","status":"onjob"}` |
| 按工号打开员工详情 | rmb_ui_organization_employee_detail，参数 `{"employeeId":"00101"}` |
| 查看流程职责指定 | rmb_duties，或 rmb_ui_organization_duty_list |
| 查询或打开角色 | rmb_roles / rmb_role，或 rmb_ui_accessctl_role_list / rmb_ui_accessctl_role_detail |

采用、忽略或编辑都不会落库。费用归属从本人选项中选择。只有点击「保存业务草稿」才会调用 POST /api/agent/applications，接入真实环境时会实际建单。SDK 在会话内按 submissionId 处理重复请求，X-Request-Id 用来追踪请求。若网络超时，请先查询列表核实结果，再决定是否重试。

## 登记与维护

在 rmb-edl 仓库中，界面、提示与字段的源文件仍为 app/agent/dsh/lib/workspace 下的 surfaces.mjs 和 forms.mjs。修改源文件或 app/agent/dsh/lib/api.mjs 后运行 `npm run sync` 更新 `vendor/advance.ts`、`vendor/organization.ts`、`vendor/accessctl.ts` 和 `vendor/api.mjs`。构建会检查快照是否一致。在独立副本中直接使用快照。不要手改 vendor 文件。

## 测试截图

下图为 Chrome 中的 DSH 交互面板。临时宿主副本通过会话工具模拟模型调用，员工及业务 API 均为本地测试数据。

[查看建议](docs/proposed.png) · [核对填写结果](docs/filled.png) · [查看保存回执](docs/saved.png)
