---
name: rmb-agent-pages
description: 打开、刷新、重启张三（E1001，3080）与李四（E1002，3081）的 rmb agent 浏览器页面（DSH profile rmb-agent-web）。用户要求打开/刷新两人的 agent 页面、token 变化后重开、或查看页面状态时使用。
user-invocable: true
disable-model-invocation: false
whenToUse: 用户说「打开张三李四的 agent 页面」「刷新两个 agent 页面」「token 换了，重开一下」「两个 agent 页面怎么没起来」时。
---

# 张三 / 李四的 rmb agent 页面

两个用户各有一个 DSH web 实例（profile `rmb-agent-web`），端口与日志固定：

| 用户 | 账号 | 端口 | 日志 | 产品助手令牌 |
|---|---|---|---|---|
| 张三 | E1001 | 3080 | `app/logs/session-dsh-e1001.log` | `/tmp/rmb-run/agent-E1001.env` |
| 李四 | E1002 | 3081 | `app/logs/session-dsh-e1002.log` | `/tmp/rmb-run/agent-E1002.env` |

页面地址是 `dsh web` 启动时打印的**带登录 token 的启动 URL**；进程重启后 URL 里的登录 token 会变。脚本从日志读最新 URL，交给浏览器，不打印 URL。

浏览器标签页标题会显示「张三 E1001 · DSH」/「李四 E1002 · DSH」：`start` 时脚本把
`RMB_AGENT_ACCOUNT` / `RMB_AGENT_NAME` 传给 DSH 进程，插件 `dsh-rmb-agent` 用它们钉住
`document.title`（见 `app/agent/dsh/README.md`）。只改了 profile/插件后要 `restart` 才生效；
标题显示 `DeepSeek Harness` 说明进程还没带上这两个变量。

## 三层凭据不要混

| 层 | 形态 | 作用 | 何时变 |
|---|---|---|---|
| DSH web 登录 token | `http://localhost:3080/?token=...` | 浏览器打开哪个 DSH 实例、以哪个实例登录；打开即自动登录，不需要 DSH 账号密码 | 每次 `dsh web` 进程重启 |
| 产品助手令牌 `RMB_AGENT_TOKEN` | 环境变量，由 `rmb-agent-dev.sh token` 签发 | 助手以哪个 rmb 员工（E1001/E1002）访问 `/api/agent` | 重新签发后，必须重启 DSH web 进程才生效 |
| DeepSeek API key | DSH 客户端已有配置 | 模型调用的凭据 | 不由本 skill/脚本管理 |

所以：
- 打开页面只看 URL 里的 `?token=`，不需要再输 DSH 账号或 API key；
- 换 `RMB_AGENT_TOKEN` 要 `restart` 进程，再用新 URL 打开；
- 如果模型能聊天但业务接口 401/403，先查 `RMB_AGENT_TOKEN`，不是 API key。

## 快速开始

```sh
scripts/rmb-agent-pages.sh open       # 打开两个页面
scripts/rmb-agent-pages.sh status     # 端口/日志/URL/令牌到期
scripts/rmb-agent-pages.sh refresh    # 重开最新启动 URL（不重启进程）
```

## 常用命令

| 目的 | 命令 |
|---|---|
| 打开两个/一个 | `open` / `open e1001` / `open e1002` |
| 重开最新 URL | `refresh [all|e1001|e1002]` |
| 启动缺失实例并打开 | `start [all|e1001|e1002]` |
| 重启实例 | `restart [all|e1001|e1002]` |
| 重发令牌后重启 | `reissue [all|e1001|e1002]` |
| 停止 | `stop [all|e1001|e1002]` |
| 状态 | `status` |
| 日志 | `logs e1001` / `logs e1002` |
| 自检 | `doctor` |

## “刷新”的语义

- **`refresh` = 重开最新启动 URL**：不重启 DSH web 进程，只从日志取最新 URL 并打开。适合你已经手动重启了进程、或启动 URL 变了。
- **`restart` = 换 env 后重启进程**：产品 `RMB_AGENT_TOKEN` 变了，必须重启 DSH web 进程才会读到新 token；重启后日志里出现新 URL，脚本再打开。
- **浏览器 Cmd-R 不够**：普通页面刷新不会让进程重新读取 `RMB_AGENT_TOKEN`；token 变化要用 `restart`。

## token 变化流程

```sh
scripts/rmb-agent-dev.sh token --account E1001
scripts/rmb-agent-dev.sh token --account E1002
scripts/rmb-agent-pages.sh restart
```

或一条命令（会先重发两个令牌）：

```sh
scripts/rmb-agent-pages.sh reissue
```

## 沙箱与运行位置

- `open` / `refresh` / `status` 可以在 agent 内直接执行（只读日志 + 打开浏览器）。
- `start` / `restart` / `reissue` 会让 `dsh` 写 `~/.dsh/profiles/rmb-agent-web`；agent 沙箱内会报 `EPERM: operation not permitted`。脚本检测到后会打印终端命令；把该命令放到终端执行即可。
- 沿用全局 `rmb-agent-web` profile，不复制凭据、不隔离会话历史。

## 排错

- **端口在听但 URL 是 stale**：日志还是上一次启动的 URL；`restart` 会清空该用户的启动日志再启动。
- **日志没有启动 URL**：进程没起来，或 `dsh` 启动失败；`logs e1001` 看尾部。EPERM 按上节在终端重跑。
- **助手调用失败**：先 `scripts/rmb-agent-dev.sh status` 确认 8082 在跑、令牌未过期。
- **打开的是旧标签**：`open` 每次都开新标签；旧标签可关掉，或直接用浏览器刷新（仅在没有换 token/重启时有效）。
- **标签标题还是 `DeepSeek Harness`**：进程启动时没带 `RMB_AGENT_ACCOUNT`/`RMB_AGENT_NAME`（或插件没起），用 `restart` 重新起进程；`open`/`refresh` 不会补这两个变量。
- **不要复制完整启动 URL 到聊天/工单**：URL 里的 `?token=` 是进程凭据。
