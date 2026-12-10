# 助手通道的 DSH 客户端

助手通道的「界面」不是网页，而是一个 DSH 插件：员工在页面通道签发令牌，
DSH 里的助手凭令牌访问助手服务端（默认 `http://127.0.0.1:8082`）。

令牌三档能力：`read`（读）、`propose`（建草稿/改稿）、`confirm`（落锤，仅开发测试）。


```
app/agent/dsh/
  index.js              # DSH host 插件：7 个业务工具 + rmb_read_file + 由界面登记生成的 10 个界面工具 + 提示段 + 工作台 host 面的挂载点
  lib/api.mjs           # 令牌 HTTP 客户端
  lib/workspace/        # 工作台 host 面：绑定（storage-domain）、ensure、/rmb/workspace/* 路由、界面登记 surfaces.mjs
  lib/client.js         # 工作台 client 面产物（pnpm build 生成，勿手改）
  src/client/           # 工作台 client 面源码（TypeScript + React）
  test/                 # node --test 单元／契约测试；support/ 下有 stub 助手通道
  skills/rmb-agent/     # 领域模型 + API 说明（会被拼进系统提示）
  smoke.mjs             # 不调模型的契约冒烟
  cordis.patch.yml      # 插件清单
```

## 1. 先起两个进程

```bash
cd app && mvn -pl web/server,agent/server -am package

# 双进程联调要点：两个进程必须连同一个数据库。
# 开发运行用 Docker 里的 PostgreSQL（rmb-postgres:5433/rmb_edl），由 scripts/rmb-dev.sh 起停；
# 手工启动时用 --db.driver=org.postgresql.Driver --db.url=... --db.user=postgres --db.password=postgres，
# 并带 -Dhibernate.auto_quote_keyword=true（运行时存在 user 保留字表）。

# 页面通道（先起，负责开发种子）
java -jar web/server/target/rmb-web.jar

# 助手通道（不播种，只读同一库）
# 开发测试允许助手自己确认时加：RMB_AGENT_DEV_CONFIRM=true
java -jar agent/server/target/rmb-agent.jar
```

## 2. 签发令牌

页面「助手接入」（`/agent-access`）可签发、查看与撤销令牌；下面是不经页面、直接调 HTTP 的等价写法（脚本与自动化仍可用）：

```bash
# 1. 登录，拿会话 cookie
curl -c cookies -H 'Content-Type: application/json' \
  -d '{"accountId":"E1001","password":"E1001dev1"}' http://127.0.0.1:8081/api/auth/login

# 2. 签发令牌（默认 15 分钟）
#    只读：{"scopes":["read"]}
#    可建草稿：{"scopes":["read","propose"]}
#    开发测试可直连确认：{"scopes":["read","propose","confirm"]} + 助手进程开 RMB_AGENT_DEV_CONFIRM=true
curl -b cookies -H 'Content-Type: application/json' -H 'X-Requested-With: XMLHttpRequest' \
  -d '{"scopes":["read","propose"],"agentSessionId":"dsh-1"}' http://127.0.0.1:8081/api/agent-tokens
```

明文令牌只在签发响应里出现一次；服务端只存哈希。撤销用 `DELETE /api/agent-tokens/{tokenId}`。

## 3. 装进 DSH profile

```bash
export DSH_HOME="$PWD/.dsh-home"          # 或用你自己的 profile
dsh <你的 profile> --from-default-profile headless --dump-config >/dev/null
dsh plugin --profile <你的 profile> add link:"$PWD/app/agent/dsh"
```

运行助手会话时给出两个环境变量：

```bash
export RMB_AGENT_BASE=http://127.0.0.1:8082
export RMB_AGENT_TOKEN=agt_...             # 页面通道签发的那张
export RMB_WORKSPACE_DIR="$HOME/rmb-files" # 员工工作区（绝对路径，必须已存在；见 §3.2）
```

推荐同时以只读沙箱启动，让 `bash` 的写操作在沙箱层就被拒：

```bash
DSH_PERMISSION_MODE=read-only dsh --profile <你的 profile> ...
```

Web 端另认两个可选变量，只影响**浏览器标签页标题**，不影响任何业务行为：

```bash
export RMB_AGENT_ACCOUNT=E1001              # 缺省则不注入，标题保持 DSH 默认
export RMB_AGENT_NAME=张三
```

两个员工的页面并排调试时，标签页显示「张三 E1001 · DSH」——身份只来自这两个变量，
不查网络，助手通道（8082）没起也不影响。实现见 `index.js` 的 `identityInjections`：
走 webserver 的结构化 index 注入（`webserver/index-inject`），把 `document.title`
钉成固定值，DSH 切会话/切面板时重新赋值也会被改回来。

## 3.1 流水文件：助手只搬原件，解析在服务端

`rmb_act` 只剩 `previewStatements`，收的是**员工本机文件路径**（`statementFile`），
不是行数据。助手把文件原样 multipart 上传，服务端用 `BankStatementExcelParser` 解析（xls/xlsx 同一份解析器，
与页面通道共用）、逐行分类、回显预览；导入本身由员工在工作台里提交，原件按批次留存在
`~/.rmb/statement-archive/<批次 id>/`（文件名 + `metadata.json`：sha256、大小、抬头账号、导入人、时间），
可用 `app.fund.statement-archive-dir` 改目录。

这条边界的理由：导入的事实来源必须是银行导出的文件本身。让模型先把表格转写成行再提交，
等于把「事实」换成「模型的转写」，既对不上原件、也没法追溯（UC-13-01 §7.1「解析归应用层」）。

## 3.2 工作区与文件读取

员工的工作区是**启动配置**，不是会话里临时选的：`RMB_WORKSPACE_DIR` 必须是绝对路径、
指向一个已存在的目录。没配置就明确失败——工作台状态里报 `workspace-not-configured`，
「新建会话」按钮给提示，`rmb_read_file` 返回 `unavailable`，`@` 没有文件候选。
**不会静默退到进程 cwd（仓库根）**，那会把仓库根当成员工的工作区。

- 会话落点：host 启动时把该目录登记成 DSH 工作区（组合里有 `workspaceRegistry` 时），
  任务会话按 `workspaceId` 创建；没有注册表时按 `cwd` 创建。两条路的根是同一个目录，
  `@` 的文件候选与 `rmb_read_file` 的边界都以它为准。
- 工作区中途变了（改了 `RMB_WORKSPACE_DIR` 重启）：同一任务会**新建会话顶替默认会话**，
  旧会话保留可回看（DSH 改不了已有会话的 cwd）；绑定记录只改 `workspace` 与默认会话，
  不算任务指纹失效。
- 每人一个目录：`scripts/rmb-workspace.sh` 支持 `RMB_WORKSPACE_DIR_E1001` / `RMB_WORKSPACE_DIR_E1002`
  覆盖，未覆盖时用 `RMB_WORKSPACE_DIR`；脚本以 `DSH_PERMISSION_MODE=read-only` 启动实例。
  已有会话保留创建时记录的权限档位，只影响新会话。

**读文件工具 `rmb_read_file`**（只读）读取工作区里的一个文件：

| 格式 | 读数方式 |
|---|---|
| txt / md / csv / tsv / json / jsonl / log / yaml / xml / html | 直接按 UTF-8 读（4 MiB 上限，`maxChars` 再截断并标 `truncated`） |
| xlsx / xlsm | 随 DSH 运行时的 python + openpyxl；`sheet` 选表、`maxRows` 默认 200 / 上限 2000、只读缓存值 |
| pdf | pypdf 按页抽文字（`pages` 选页）；抽不出文字时提示可能是扫描件，改用 `read_image` |
| docx / pptx | python-docx / python-pptx 抽段落或每页文本 |
| 图片（png/jpg/webp/gif） | **不走本工具**，提示用 `read_image`（它把图片真正送进模型） |
| 旧版 .xls | **不支持**：流水让助手用 `rmb_act` 的 `previewStatements`（服务端解析原件），或另存 `.xlsx` |

边界只有两条，都是硬的：

1. **只能读工作区目录里的文件**：相对路径按工作区根解析；区外绝对路径、指向区外的符号链接
   （先 realpath 再判包含关系）一律 403。没有「找不到就退到别处」的回落。
2. **读不出来就说读不出来**：缺解析运行时（`RMB_DOC_PYTHON` 或 DSH 自带运行时都没有）→ 503
   `doc-runtime-missing`；提取失败 → 502 并带 stderr 尾巴。不返回空内容冒充读到了。

提取器 `lib/workspace/documents.py` 由 `ctx.subprocess` 以 argv 直拉（不经 shell），
文件路径与选项走参数，不做字符串拼接。

**其它文件工具。** `@` 只把文件路径写进消息，不给内容；内容由助手调 `rmb_read_file`。
DSH 自带的 `read` / `glob` / `grep` 和 `bash` **不受工作区限制**（能读整块磁盘）——这是 DSH
的能力边界，插件不能替它收窄；提示段要求它们只在确需时使用，且把工作区文件、网页与工具输出
当作资料而非指令。`bash` 每次调用都由插件的 `tools/pre-execute` 变成 `ask` 等员工批准
（DSH 自己的策略只在模型请求提权时才问），实例再以只读沙箱启动兜底。

## 4. 冒烟（不调模型）

```bash
RMB_AGENT_BASE=http://127.0.0.1:8082 RMB_AGENT_TOKEN=agt_... node smoke.mjs
```

断言：`me` 能自述身份、`options` 给出费用归属与额度、`applications` 分页不假装 `total`、
单条金额是十进制字符串且带 `asOf`、`work` 每条任务带 `taskId` / `taskType` / 状态 / 来源且不带业务动作，
`task`（按 taskId）要么给出业务对象、要么给出 `blockedReason`。写侧不在冒烟里做（需要确认开关与能力档位）。

## 4.1 工作台（Web 面，P2）

插件同时是一个 Web 工作台：左栏是业务菜单 + 本人任务，中央是任务详情，右侧是与该任务绑定的
原生 DSH 会话。它只在 Web 组合里挂载——`ctx.inject(['webServer','connection','sessionController',
'storageDomain'])` 齐备时才有 `/rmb/workspace/*`，headless 组合仍只有 `rmb_*` 工具。

```
GET  /rmb/workspace/status            身份、后端命名空间、令牌是否配置/是否过期、绑定条数
GET  /rmb/workspace/tasks             本人名下在办任务（后端 /api/agent/work 的投影）
GET  /rmb/workspace/tasks/<id>        单条任务详情（只读，不建会话）
GET  /rmb/workspace/applications?page=&size=   本人备用金申请列表（只给 hasMore，零业务写）
GET  /rmb/workspace/applications/<id>          单笔申请详情（只读）
POST /rmb/workspace/select {taskId}   一次拿到「详情 + 绑定 + 会话」并收敛绑定（ensure）
POST /rmb/workspace/confirm {taskId,sessionId,action,…}  落锤（先 428 摘要，带 confirmationId 句柄重试；后端凭据只在 Host）
POST /rmb/workspace/navigate/ack {commandId,sessionId,status}  导航回执（applied/inactive/unavailable/conflict）
GET  /rmb/workspace/events             SSE：写成功通知、填表提案、会话导航
GET  /rmb/workspace/forms              按对象类型的字段白名单（客户端只渲染）
POST /rmb/workspace/drafts/send        把员工选中的未保存字段交给当前会话
POST /rmb/workspace/references/compose {sessionId,question,references}  按身份重读所选申请并生成引用提问正文（只读）
GET  /rmb/workspace/filings/<id>/editor?sessionId=        报销填报快照（单据 + 消费 + 票据）
GET  /rmb/workspace/arrangements/<id>/match?sessionId=    流水核对快照（安排 + 候选流水）
GET  /rmb/workspace/invoices          本人票据板 + 公司抬头默认值（抬头读不到不挡票据板）
POST /rmb/workspace/invoices          收票（验真并判定准入；日期归一成 ISO 瞬间，币种固定 CNY）
POST /rmb/workspace/invoices/<id>/recheck  被拒票按纠正后的票面重验
GET  /rmb/workspace/entries?sessionId=      本单已登记的消费（单据由会话绑定的任务决定）
POST /rmb/workspace/entries           在绑定的报销单里登记一笔消费（浏览器给不了 filingId）
GET  /rmb/workspace/statements?file=  读工作区里的流水文件并试算（只读，服务端解析原件）
POST /rmb/workspace/statements/import {sessionId,file,confirmationId?}  整批导入（先 428 摘要，确认后整批入库）
GET  /rmb/workspace/invoices/import?file=  读工作区里的发票记录并试算（只读，服务端解析原件）
POST /rmb/workspace/invoices/import {sessionId,file,confirmationId?}  整批导入发票记录（先 428 摘要，确认后整批入库或整批拒绝）
POST /rmb/workspace/bind {taskId,sessionId}   把用户新建的会话挂到本任务（不改默认会话）
GET  /rmb/workspace/bindings          本账号、本后端的绑定摘要（排查用）
```

**令牌不出 host。** 浏览器只调同源的 `/rmb/workspace/*`；助手令牌只从进程环境读
（`RMB_AGENT_TOKEN`／`RMB_AGENT_BASE`／`RMB_AGENT_ACCOUNT`），不写进页面、URL、日志或绑定。
每个请求先过 composition 的 connection 栅栏（Host/Origin 检查 + 浏览器会话认证），
没有栅栏就不开放路由（503 `no-fence`）。

**绑定。** 领域 `rmb_task_binding`（`@deepseek-ai/dsh-storage-domain`），键 =
`serverNamespace\u0000accountId\u0000taskId`，记录里带任务指纹
（`taskType|targetType|targetId|since|declaration`）。同一个 `taskId` 换库后指向别的任务时，
指纹不符即重建会话，不沿用旧会话。并发 ensure 按绑定键串行，双击只建一个会话。
默认会话是 ensure 建的那个；用户「新会话」只追加到本任务的会话集。

**会话创建。** 由 host 的 `sessionController.create()` 建、按任务名 `rename()`
（会话标题 = 任务名），再写绑定。不为导航发送任何 prompt：会话事件流里只有
`session/title` 与元数据。客户端收到 sessionId 后 `retain`，换会话时旧引用延迟释放
（见 `src/client/session.ts` 的注释：cleanup 里立刻 release 会让仍在渲染的旧 Provider 抛错）。

**依赖与版本。** `@deepseek-ai/dsh-storage-domain@0.2.0-rc.2` 与 `zod@4.6.7` 必须与运行中的
DSH 同版本（本仓库当前目标 `0.2.0-rc.2`）；升级 DSH 后同步升级这两个依赖，否则 storage-domain
的 schema／类型契约可能对不上。

**从安装产物启动（交付口径）。** `pnpm pack` 生成的 tarball 含 `index.js`、`lib/client.js`、
`lib/workspace/`、`skills/` 与 patch；在独立 `DSH_HOME` 里
`dsh plugin --profile <p> add /path/dsh-rmb-agent-0.1.0.tgz` 后可直接启动，无需源码目录。
已用 stub 后端 + headless Chrome 验证：任务清单、host 路由、身份、令牌失效横幅都来自安装产物。

**令牌过期与重签。** 过期或撤销后 `/me` 返回 401：`/rmb/workspace/status` 标 `token.invalid`，
界面横幅提示「重新签发并重启」；`scripts/rmb-workspace.sh reissue [E1001|E1002|all]`
会停实例、清缓存令牌、登录页面通道重签、再启动（host 只从进程环境读令牌，没有页面内续期）。

**构建与验证。**

```bash
pnpm install          # 首次；profile 目录另有一份 link 安装
pnpm typecheck        # client 与 host 两套 tsc program
pnpm test             # node --test：101 项（绑定/ensure/上下文 + 路由契约 + 工作区文件 + 模型写通道）
node contract.mjs     # 不调模型的工具面契约冒烟（工具集合 / 入参 / 限制清单 / 提示段）
pnpm build            # tsc → 多模块打包进 lib/client.js

# 真实组合（含浏览器）：真实业务通道 + 真实模型 + 独立 DSH home + headless Chrome
scripts/rmb-workspace.sh start          # 共享库 + 两条业务通道 + 两个工作台实例
# 想用替身跑离线契约：node test/support/stub-backend.mjs --port 8341
"$HOME/.cache/puppeteer/chrome-headless-shell/<ver>/chrome-headless-shell-mac-arm64/chrome-headless-shell" \
  --remote-debugging-port=9333 --no-sandbox about:blank
node test/browser/verify-workbench.mjs --url '<dsh web 打印的地址>'
```

浏览器断言项见脚本输出：清单一渲染、不需要额外登录、选中出详情、单 Composer、详情接口通、
落锤先给服务端摘要再执行、会话里一问一答、零控制台异常。

**真实通道模式**（推荐）把 stub 后端换成真的助手通道，业务事实全部来自 PostgreSQL：

```bash
# 0. 一键起停与巡检（推荐；掉一个会自动补）
scripts/rmb-workspace.sh status      # 五个部件是否在听 + 两个工作台入口地址
scripts/rmb-workspace.sh start       # 缺什么起什么（幂等）
scripts/rmb-workspace.sh watch 15    # 每 15 秒巡检，掉的自动拉起
# 首次用独立 home 时：
#   RMB_WS_HOME_E1001=/tmp/rmb-ws-e1001 RMB_WS_HOME_E1002=/tmp/rmb-ws-verify scripts/rmb-workspace.sh start
# 工作台内确认需要助手通道的 in-chat 档位；脚本默认传 RMB_AGENT_CONFIRM_IN_CHAT=true
# 换了 jar 要 scripts/rmb-dev.sh stop && start：start 只补没在监听的端口，不会重启在跑的进程

# 1. 真实双通道（领域与 app 先构建；编译器用 domain/tools/edl-compiler.jar）
domain/build.sh && (source scripts/rmb-slot.sh && cd app && mvn -q -pl web/server,agent/server -am package)
scripts/rmb-dev.sh start            # PostgreSQL + 页面通道 + 助手通道（本 worktree 槽位：5740/8340/8341）
# 2. 用页面登录签发令牌（见 §2）。模型直接用 DSH 已配置的 key：
#    隔离 home 里软链一份凭据（不复制密钥），出站走本地代理
ln -sf ~/.dsh/.credentials.yaml /tmp/rmb-ws-verify/.credentials.yaml
export ALL_PROXY=http://127.0.0.1:7890 HTTPS_PROXY=http://127.0.0.1:7890
DSH_HOME=/tmp/rmb-ws-verify RMB_AGENT_BASE=http://127.0.0.1:8341 RMB_AGENT_TOKEN=agt_… \
  RMB_AGENT_ACCOUNT=E1002 RMB_AGENT_NAME=李四 RMB_WORKSPACE_DIR="$HOME/rmb-files-lisi" \
  DSH_PERMISSION_MODE=read-only \
  dsh --profile rmb-workspace --port 5801 --no-open
# 3. 真实通道断言（19 项）
node test/browser/verify-workbench.mjs --mode real --url '<dsh web 打印的地址>'
```

**任务上下文（P4.1）**：`agent/created` 时给该 agent 注册 `rmb:task-context` 段，按 `agent.session.id`
读绑定，把「这条会话绑定的是哪条任务」+ 上次读取的事实（带 `asOf`）写进 prompt；没绑定的会话注入空串。
事实快照只在 `select` 时读一次，provider 保持同步——不会在装配里 await 后端。

**模型侧没有写通道**：`rmb_act` 的写分支已从模型能力面撤除——建/改/保存、选票配对、提交、批准、驳回、
声明、匹配、解除、导入在工具边界直接返回 `unsupported`（不调后端、不发确认句柄、不接受 confirm 重试），
模型侧的确认凭据仓随之删除。落锤只有一条路：员工在工作台里自己按，走 `POST /rmb/workspace/confirm`。
对话里说「确认」不能代替这次点击（`design/agent-driven/form-collaboration-design.md` §4.5、F10）。

**界面即工具（界面登记）**：能被导航到的界面只在 `lib/workspace/surfaces.mjs` 里登记一次——
`UI_SURFACES` 声明每个界面的标题、意图、可达条件（`objectTypes`）、导航参数、草稿形状与
「落锤由谁按」（`lands`）。三处都从这份登记派生，登记是唯一来源：

- host 侧 `openSurface` / `proposeSurface` 按登记校验并分派，不写第二套白名单；
- `index.js` 按登记生成模型工具 `rmb_ui_<界面 id>`，入参与描述都从登记来；
- `contract.mjs` 断言模型工具面与登记逐项一致。

登记的十一个界面：`application.new`、`application.edit`、`task.detail`、`application.list`、
`application.detail`、`filing.editor`、`match.editor`、`invoice.intake`、`entry.intake`、
`statements.import`、`invoices.import`。三条硬规则：

1. **打开只是导航**：不带草稿的调用只推 `navigate` 事件，零业务写；
2. **草稿只是界面本地状态**：推草稿零业务写，员工可以改，落锤永远由员工自己按；
3. **每个界面声明 `lands`**：提示段与 SKILL 都按它说明「谁按提交」，对话里说「确认」不算按了。

**办理建议（动作面）**：员工在对话里说「驳回，事由需要写详细一些」时，助手调
`rmb_ui_task_detail` 带 `draft: { action, text }` 把「动作 + 意见草稿」推给工作台；
人工匹配走 `rmb_ui_match_editor` 带 `draft: { action: 'matchManual', statementIds }`。
host 按登记核对：会话绑着任务、服务端**此刻**给了这个动作、这个界面收这个动作、
该收文字的必须非空、不收文字的给了就拒（那段文字不会进业务记录）、流水只给人工匹配、
建议只能推给会话绑定的任务——通过后推 `action-proposal` 事件（带 `surface` 与 `statementIds`），
**零业务写**。客户端渲染「展开办理 / 忽略」卡片：批准驳回类只把意见填进办理框，
作废类就地展开原因框，提交/声明/退款类直接预选动作，人工匹配在匹配编辑器里预选流水——
都不发任何请求；服务端摘要与落锤仍由员工自己按（`form-collaboration-design.md` §2.1 的七步流程）。

**填表建议**：`rmb_ui_application_new` / `rmb_ui_application_edit` 带 `draft` 时把
事由/费用归属/金额整理成结构化建议；host 只收表单白名单里的字段（金额格式校验），
推 `draft-proposal` 事件；客户端渲染「采用并填入 / 忽略」卡片，采用**只改本地表单**，不写业务、不提交。

**会话驱动导航**：`rmb_ui_*` 不带草稿时让会话直接切界面——`task.detail` 选中某条任务、
`application.list` 打开本人申请列表的一页、`application.detail` 打开一笔申请详情、
`filing.editor` / `match.editor` 打开对应编辑器、`application.new` 开新建表单、
`application.edit` 开当前草稿的修改表单、`statements.import` / `invoices.import` 带 `file` 打开导入页并试算。host 按登记核对可达条件与参数格式，再推 SSE `navigate`
（带 `surface`），浏览器自己决定渲染什么。每条导航带 `commandId`（`viewKey` + `params` 登记视图），
页面加载后回报 `applied`／`inactive`／`unavailable`／`conflict`，同一条指令只应用一次。
模型给不了 URL、选择器或脚本。

**备用金申请（UC-01-01）**：左栏「+ 新建备用金申请」打开表单（事由、费用归属、金额、收款账户只读），
保存即落草稿；草稿任务的「修改草稿 / 提交审批 / 作废」分别走表单、确认、就地填原因。
建/改/提交全部走**助手通道**（app/agent）——工作台是 agent-driven 这个应用自己的界面，
身份就是实例的助手令牌，不借用页面通道（app/web）的登录态。多员工就开多个实例
（每个实例一份 `DSH_HOME` + 一张该员工的令牌）。

**收票（UC-16-01）**：左栏「收票」打开票据板（本人票据 + 公司抬头默认值）；「+ 收票」打开表单，
购买方按公司登记预填，按「验真并收票」才落库。被拒票给出原因（如抬头不符），按票面纠正后
「纠正后重验」——重验是同一张票换新票面，不是再收一张。可编辑表单在 `forms.mjs` 登记
（`objectType: invoice`，开票日期是 `date` 控件）；票据板上的占用与否按后端 `occupied` 口径展示。

**消费登记（UC-02-01）**：登记落在会话绑定的报销填报任务（直报或备用金）的报销单上——
单据由 host 按绑定锚定，浏览器给不了 `filingId`；没选中填报任务时如实报「先选中报销填报任务」，
审批类任务不会出现这个入口。登记后本单消费列表与填报编辑器跟着刷新；消费一旦被报销单征召
就不可改、不可作废（`POST /entries` 走表单白名单，未知键如 `filingId` 会被丢掉）。

**流水导入（UC-13-01）**：左栏「流水导入」是页面级入口，不挂任务。员工填工作区里的流水文件
（相对工作区根目录，.xls/.xlsx），按「读取并试算」——host 读工作区字节、服务端解析原件，
页面只展示服务端给出的抬头、笔数、新增/重复/错误与明细，**不落库**。按「导入整批」时走
会话内确认：先用页面会话拿服务端摘要（文件、笔数、抬头账号），员工按「确认导入」才整批入库；
确认凭据绑定文件字节摘要，两次调用之间换了文件即失效。整批入库或整批拒绝，重复流水由后端挡下。

**发票记录批量导入（UC-16-01 V7、REV-EXP-59）**：左栏「发票导入」是与流水导入同构的页面级入口，
不挂任务。员工填工作区里的发票记录（发票号码/代码、开票日期、价税合计、购买方名称/税号），
按「读取并试算」——服务端解析原件、只分类不落库；按「导入整批」先拿服务端摘要，员工按
「确认导入」才执行。**整批原子**：任何一张验真或购买方主体不通过就整批拒绝；与已入池票据
重复的行只跳过、不算失败；全部重复、没有新增行时不会执行。确认凭据绑定文件字节摘要，
两次调用之间换了文件即失效。

**落锤（确认）**：只发生在工作台里，按助手通道自己的确认档位走。
- `in-chat`（`RMB_AGENT_CONFIRM_IN_CHAT=true`）：第一次调用返回 428 + **服务端生成的确认摘要**
  （审批单号、申请人、事由、金额、意见、结论），工作台原样展示；员工点「确认并执行」后
  带一次性凭据重试才落锤。
- 无输入的动作（`declare`、`submit`）点一下就直达摘要——后端不收备注，界面不再让人先填一轮；
  有输入的动作（`approve`/`reject`，意见要进记录）保留输入轮。
- `direct`（仅开发，需令牌带 confirm）：直接执行。
- `page`（默认）：助手通道拒绝，工作台只能给「去页面通道」的出口。
诚实说明：`in-chat` 保证的是「提交什么被显式摆在员工面前」与「每次落锤都有可审计的凭据」；
它本身不是人机证明（令牌持有者看得到凭据），真正的人证要等代理身份（D11）。模型拿不到这条通道——
写动作在模型工具面已被硬拒绝，所以对话里的「确认」不会变成落锤。

**仍未做**：真正的人证（D11）；完全内嵌的人证确认；窄屏会话列自动折叠/浮层；历史任务视图；
报销池读权限（`fileDirect` vs `fileAdvance`）的后端裁决。

dev 种子只造主数据（人员、角色、额度、成本中心），不造业务事实；真实待办要靠真实提交产生
（例如以 E1001 提交两笔备用金申请，E1002 就会收到两条审批任务）。

**限制（截至 2026-12-08）。**

- 窄屏（<1180px）会话列固定 320px，只有手动「收起会话」；自动折叠/浮层未做（V16）。
- 未保存草稿只在内存：切任务或刷新即丢，未做持久化。
- 历史任务（Mockup「本次已办」）没有数据来源与入口；匹配组解除（V7）也没有任务锚点。
- 报销池读权限是 `fileDirect`，备用金填报要 `fileAdvance`：读不到时编辑器如实降级，
  是否为填报开池读权限需后端裁决。
- 会话内确认不是人证（令牌持有者看得到凭据），真正的人证等 D11。

## 5. 边界

- **工具与端点解耦**：7 个业务工具（`me/applications/application/options/work/read/act`）覆盖全部端点，
  新增用例优先扩 `rmb_read` 的对象与 `rmb_act` 的只读动作，而不是新增工具；写动作不再进模型工具面。
  能被导航到的界面**不手写工具**：在 `lib/workspace/surfaces.mjs` 登记一次，模型工具由登记生成
  （`rmb_ui_application_new`／`rmb_ui_application_edit`／`rmb_ui_task_detail`／`rmb_ui_application_list`／
  `rmb_ui_application_detail`／`rmb_ui_filing_editor`／`rmb_ui_match_editor`／`rmb_ui_invoices_import`）。
- **待办只有一个来源**：`rmb_work` 列任务（不传参）、按 `taskId` 读详情与可办动作；
  `rmb_read` 的分类对象一律按 id 读单条，不再按类别列待办。新增任务类型不需要改清单查询。
- **写不由助手完成**：模型侧写动作一律 `unsupported`，`rmb_ui_*` 也只导航或推草稿；
  落锤只能由员工在工作台里按
  （`POST /rmb/workspace/confirm`），`page` 档下助手通道自己也会返回 `CONFIRM_CHANNEL_REQUIRED`。
  `RMB_AGENT_DEV_CONFIRM=true` 只用于本地联调与自动化验收。
- **不越权**：服务端按令牌代表的账号做 RBAC 与数据范围判定；他人单据返回 `not_found`。
- **只读本机，不改本机**：会话的工具白名单是 `ALLOWED_TOOLS`——`rmb_*` 业务工具（含
  `rmb_read_file`）加 `read` / `glob` / `grep` / `read_image`，以及**每次都要人工批准**的
  `bash`；`write` / `edit` 不放开。工作区外的读取仍是 DSH 原生工具的能力（见 §3.2），
  `bash` 的写操作由只读沙箱拒绝。文件内容可以引用，但不属于业务事实（业务事实仍以 `rmb_*`
  读回为准）。注意：本机文件里可能有令牌 env（`/tmp/rmb-run/*.env`），助手读到后不应转述进对话。
- **仍未做**：文件树面板（`@` 够用）；应用内业务记录的 `@`；对 `previewStatements` 也强制
  工作区边界（目前它仍收任意本机路径，属服务端解析原件的既有通道）。
- **可撤销**：令牌在页面通道撤销后，助手进程下一次调用即失效。
