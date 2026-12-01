---
name: rmb-agent-dev
description: 启动、重启、清理 rmb 的 agent-driven 调试环境（PostgreSQL 5433/rmb_edl、页面通道 8081、助手通道 8082、助手令牌与 env）。用户要求启动/重启/停止/清库、签发助手令牌、排查助手通道时使用。
user-invocable: true
disable-model-invocation: false
whenToUse: 用户说「起一下 agent 调试环境」「重启后端」「清一下开发库」「给张三/李四发个 token」「助手调不通」时。
---

# rmb agent-driven 后端调试

`scripts/rmb-dev.sh` 只管进程；本 skill 用 `scripts/rmb-agent-dev.sh` 补上构建检查、dev-confirm 模式、令牌签发、清理与自检。

## 快速开始

```sh
scripts/rmb-agent-dev.sh up          # 起共享库 + 页面 + 助手；签发 E1001 令牌
scripts/rmb-agent-dev.sh status      # 进程/端口/jar/confirm 模式/令牌到期
scripts/rmb-agent-dev.sh token --account E1002
```

两个用户（张三 E1001、李四 E1002）的 agent 浏览器页面见另一个 skill：`rmb-agent-pages`。

## 约定

- `up` 默认以 `RMB_AGENT_DEV_CONFIRM=true` 启动助手通道，令牌默认 `read,propose,confirm`；`--no-confirm` 关闭，令牌为 `read,propose`。
- 本 skill 的令牌是 **rmb 产品助手令牌**（`RMB_AGENT_TOKEN`），不是 DSH 客户端调模型用的 DeepSeek API key；后者沿用客户端已有配置，不需要每页输入。
- 令牌 env 写入 `/tmp/rmb-run/agent-<账号>.env`（600），默认 E1001 另建 `agent.env` 链接；明文只在签发时写文件，不打印。
- `up` 会先看构建产物是否比运行副本新；是则重启两个通道，避免端口在听但跑旧代码。
- 开发账号约定密码：E1001 `E1001dev1`，E1002 `E1002dev2`；库被改过时用 `--password` 或 `RMB_AGENT_PASSWORD`。

## 常用命令

| 目的 | 命令 |
|---|---|
| 启动/更新 | `up [--build] [--no-confirm] [--account E1001]` |
| 停止 | `down` / `down --all` |
| 重启 | `restart [--build] [--no-confirm]` |
| 状态 | `status` |
| 日志 | `logs web` / `logs agent` / `logs db` |
| 签发令牌 | `token --account E1001 [--scopes read,propose,confirm] [--ttl 86400]` |
| 冒烟 | `smoke [--account E1001]` |
| 无头对话 | `ask "帮我申请 3500 元备用金"` |
| 清运行目录 | `reset --run`（停两个通道，删 `/tmp/rmb-run`，保留数据库） |
| 清开发库 | `reset --data --yes`（停通道，drop/create `rmb_edl`；Docker 容器与其它库保留） |
| 全清 | `reset --all --yes` |
| 构建 | `build [--ui]` |
| 自检 | `doctor` |
| 打印 env | `env [--account E1001]` |

## 边界与排错

- **清库是破坏性的**：`reset --data` 必须显式 `--yes`；会先停两个通道，再 drop/create `rmb_edl`。Docker 容器 `rmb-postgres` 和其它库（如其它项目的 `rmb`）保留，不删数据文件。
- **dev-confirm 仅本地**：`true` 时助手可直接确认写操作；正式环境不要打开。
- **不要打印令牌**：`status` 只显示账号、范围和到期时间；`env` 只打印 `source ...`。
- **沙箱**：`build` 需要写 `~/.m2`；`ask` / `restart` 会写 DSH profile，agent 沙箱内可能报 `EPERM` 或 `Operation not permitted`。遇到时把命令放到终端运行。
- **登录 401**：密码不是约定值；`reset --data --yes` 重新播种，或 `token --password ...`。
- **助手 403**：令牌账号缺少对应权限；smoke 会调用 `matches/active`，需要同时具备报销经办与资金办理权限，开发种子把两类权限拆给了 E1001/E1002。
- **端口占用**：`status` 会指出是谁在听；`down` 只停本项目记录/端口上的进程。

## 与另一个 skill 的关系

- 本 skill 负责「服务起来、令牌有了」。
- `rmb-agent-pages` 负责「把张三/李四的 agent 浏览器页面打开/刷新」；它读取本 skill 写出的 env 和启动 URL。
- 换令牌后：`token --account E1001`、`token --account E1002`，再在终端 `scripts/rmb-agent-pages.sh restart`。
