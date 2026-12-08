# 助手通道的 DSH 客户端

助手通道的「界面」不是网页，而是一个 DSH 插件：员工在页面通道签发令牌，
DSH 里的助手凭令牌访问助手服务端（默认 `http://127.0.0.1:8082`）。

令牌三档能力：`read`（读）、`propose`（建草稿/改稿）、`confirm`（落锤，仅开发测试）。


```
app/agent/dsh/
  index.js              # DSH host 插件：9 个工具 + 提示段 + 工作台 host 面的挂载点
  lib/api.mjs           # 令牌 HTTP 客户端
  lib/workspace/        # 工作台 host 面：绑定（storage-domain）、ensure、/rmb/workspace/* 路由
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

`rmb_act` 的 `previewStatements` / `importStatements` 收的是**员工本机文件路径**（`statementFile`），
不是行数据。助手把文件原样 multipart 上传，服务端用 `BankStatementExcelParser` 解析（xls/xlsx 同一份解析器，
与页面通道共用）、逐行分类、回显预览；员工认可后确认导入，原件按批次留存在
`~/.rmb/statement-archive/<批次 id>/`（文件名 + `metadata.json`：sha256、大小、抬头账号、导入人、时间），
可用 `app.fund.statement-archive-dir` 改目录。

这条边界的理由：导入的事实来源必须是银行导出的文件本身。让模型先把表格转写成行再提交，
等于把「事实」换成「模型的转写」，既对不上原件、也没法追溯（UC-13-01 §7.1「解析归应用层」）。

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
pnpm test             # node --test：51 项（绑定/ensure/上下文 + 路由契约）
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
  RMB_AGENT_ACCOUNT=E1002 RMB_AGENT_NAME=李四 \
  dsh --profile rmb-workspace --port 5801 --no-open
# 3. 真实通道断言（19 项）
node test/browser/verify-workbench.mjs --mode real --url '<dsh web 打印的地址>'
```

**任务上下文（P4.1）**：`agent/created` 时给该 agent 注册 `rmb:task-context` 段，按 `agent.session.id`
读绑定，把「这条会话绑定的是哪条任务」+ 上次读取的事实（带 `asOf`）写进 prompt；没绑定的会话注入空串。
事实快照只在 `select` 时读一次，provider 保持同步——不会在装配里 await 后端。

**写范围（P4.2）**：`approve` / `reject` / `approveFiling` / `rejectFiling` 这四类落锤先比对绑定任务的
办理对象；越界直接拒绝（「对象 #N 不属于当前会话绑定的任务」），请求不会打到后端。

**会话驱动导航（P4.3）**：`rmb_open` 让会话直接切页面——白名单五个去处
（`new-application` 开新建表单、`edit-application` 开当前草稿的修改表单、`open-task` 选中某条任务、
`applications` 打开本人申请列表的一页、`application` 打开一笔申请详情），
表单预填只对前两者有意义；host 只做白名单与格式校验，再推 SSE `navigate`，
浏览器自己决定渲染什么。每条导航带 `commandId`（`viewKey` + `params` 登记视图），
页面加载后回报 `applied`／`inactive`／`unavailable`／`conflict`，同一条指令只应用一次。
模型给不了 URL、选择器或脚本。实测：草稿页说「修改金额到 4000 元」→ 表单直接打开并预填。

**会话与表单联动（P4.3）**：开表单时工作台自动建一条**页面会话**（不绑定任务）。员工在对话里说
「北京出差，3500 元」，助手调 `rmb_propose_form` 把事由/费用归属/金额整理成结构化建议；
host 只收这三个字段（白名单 + 金额格式校验），推 `draft-proposal` 事件；客户端渲染
「采用并填入 / 忽略」卡片，采用**只改本地表单**，不写业务、不提交。

**备用金申请（UC-01-01）**：左栏「+ 新建备用金申请」打开表单（事由、费用归属、金额、收款账户只读），
保存即落草稿；草稿任务的「修改草稿 / 提交审批 / 作废」分别走表单、确认、就地填原因。
建/改/提交全部走**助手通道**（app/agent）——工作台是 agent-driven 这个应用自己的界面，
身份就是实例的助手令牌，不借用页面通道（app/web）的登录态。多员工就开多个实例
（每个实例一份 `DSH_HOME` + 一张该员工的令牌）。

**落锤（确认）**：按助手通道自己的确认档位走。
- `in-chat`（`RMB_AGENT_CONFIRM_IN_CHAT=true`）：第一次调用返回 428 + **服务端生成的确认摘要**
  （审批单号、申请人、事由、金额、意见、结论），工作台原样展示；员工点「确认并执行」后
  带一次性凭据重试才落锤。
- 无输入的动作（`declare`、`submit`）点一下就直达摘要——后端不收备注，界面不再让人先填一轮；
  有输入的动作（`approve`/`reject`，意见要进记录）保留输入轮。
- `direct`（仅开发，需令牌带 confirm）：直接执行。
- `page`（默认）：助手通道拒绝，工作台只能给「去页面通道」的出口。
诚实说明：`in-chat` **不是人机证明**——令牌持有者（因而模型）也看得到凭据；它保证的是
"提交什么被显式摆在员工面前"与"每次落锤都有可审计的凭据"。真正的人证要等代理身份（D11）。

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

- **工具与端点解耦**：7 个工具（`me/applications/application/options/work/read/act`）覆盖全部端点，
  新增用例优先扩 `rmb_read` / `rmb_act` 的对象与动作，而不是新增工具。
- **待办只有一个来源**：`rmb_work` 列任务（不传参）、按 `taskId` 读详情与可办动作；
  `rmb_read` 的分类对象一律按 id 读单条，不再按类别列待办。新增任务类型不需要改清单查询。
- **确认不由助手完成**：落锤动作在正式环境返回 `CONFIRM_CHANNEL_REQUIRED`，要求员工到页面确认；
  `RMB_AGENT_DEV_CONFIRM=true` 只用于本地联调与自动化验收。
- **不越权**：服务端按令牌代表的账号做 RBAC 与数据范围判定；他人单据返回 `not_found`。
- **只读本机，不改本机**：会话的工具白名单是 `ALLOWED_TOOLS`——`rmb_*` 业务工具加
  `read` / `glob` / `grep`；`bash`、`write`、`edit` 不放开。文件内容可以引用，但不属于业务事实
  （业务事实仍以 `rmb_*` 读回为准）。注意：本机文件里可能有令牌 env（`/tmp/rmb-run/*.env`），
  助手读到后不应转述进对话。
- **可撤销**：令牌在页面通道撤销后，助手进程下一次调用即失效。
