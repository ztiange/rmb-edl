# 助手通道的 DSH 客户端

助手通道的「界面」不是网页，而是一个 DSH 插件：员工在页面通道签发令牌，
DSH 里的助手凭令牌访问助手服务端（默认 `http://127.0.0.1:8082`）。

令牌三档能力：`read`（读）、`propose`（建草稿/改稿）、`confirm`（落锤，仅开发测试）。


```
app/agent/dsh/
  index.js            # DSH host 插件：7 个工具 + 提示段
  lib/api.mjs         # 令牌 HTTP 客户端
  skills/rmb-agent/   # 领域模型 + API 说明（会被拼进系统提示）
  smoke.mjs           # 不调模型的契约冒烟
  cordis.patch.yml    # 插件清单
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
