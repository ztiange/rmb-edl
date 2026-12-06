#!/usr/bin/env bash
# 并行 worktree 的共享资源隔离：按 checkout 派生槽位，给出运行目录与 Maven 本地仓库的默认值。
#
# 为什么需要：
#   - domain/build.sh 末尾的 mvn install 把 edu.fudan.lang.edl:rmb:1.0.0-SNAPSHOT 写进共享
#     ~/.m2，版本号相同，别的 checkout 的 app 构建/测试会静默用上别人的领域模型；
#   - /tmp/rmb-run 里的 pid 与 jar 副本是全局的，按端口兜底的 stop 会杀掉别的 checkout 的通道。
#
# 用法：
#   source scripts/rmb-slot.sh
#     手工跑根级 mvn（package / test）前必须先 source，否则 app 仍从共享仓库解析 rmb jar。
#     scripts/rmb-dev.sh、scripts/rmb-agent-dev.sh、scripts/rmb-agent-pages.sh
#     与 domain/build.sh 会自动 source。
#
# 槽位：linked worktree（.git 是文件）取「上级目录名-目录名」，主仓库（.git 是目录）为空槽，
#       运行目录仍是 /tmp/rmb-run，既有习惯不变。RMB_SLOT 可显式覆盖。
#
# Maven：head 仓库放在 checkout 内的 .m2-head，mvn install 只写这里；tail 指向共享
#        ~/.m2/repository，第三方依赖照常解析、不重新下载。链式本地仓库需要 Maven 3.9+。
#        RMB_RUN_DIR、MAVEN_OPTS 里的 maven.repo.local 已显式设置时不覆盖。

# 本文件会被 bash 脚本 source，也可能被交互终端（zsh）source：取自身路径的方式要两边都成立。
if [ -n "${BASH_SOURCE+x}" ]; then
  _slot_self="$BASH_SOURCE"
else
  _slot_self="$0"
fi
RMB_SLOT_ROOT="$(cd "$(dirname "$_slot_self")/.." && pwd)"

if [ -z "${RMB_SLOT:-}" ]; then
  if [ -f "$RMB_SLOT_ROOT/.git" ]; then
    RMB_SLOT="$(basename "$(dirname "$RMB_SLOT_ROOT")")-$(basename "$RMB_SLOT_ROOT")"
    RMB_SLOT="${RMB_SLOT//[^A-Za-z0-9_-]/-}"
  else
    RMB_SLOT=""
  fi
fi
export RMB_SLOT

if [ -z "${RMB_RUN_DIR:-}" ]; then
  if [ -n "$RMB_SLOT" ]; then
    RMB_RUN_DIR="/tmp/rmb-run-$RMB_SLOT"
  else
    RMB_RUN_DIR="/tmp/rmb-run"
  fi
fi
export RMB_RUN_DIR

# 端口与数据库：主仓库保持既有默认值；worktree 按槽位哈希偏移，并各起自己的 PostgreSQL 容器，
# 这样 db-reset / stop --all 只影响本 checkout。偏移撞车（1/100 概率）时用 RMB_* 显式覆盖。
if [ -n "$RMB_SLOT" ]; then
  _slot_hash=$(printf '%s' "$RMB_SLOT" | shasum -a 256 2>/dev/null | cut -c1-4)
  [ -n "$_slot_hash" ] || _slot_hash=$(printf '%s' "$RMB_SLOT" | sha256sum 2>/dev/null | cut -c1-4)
  [ -n "$_slot_hash" ] || _slot_hash=0000
  _slot_off=$(( 0x${_slot_hash} % 100 * 10 ))
  : "${RMB_WEB_PORT:=$(( 8100 + _slot_off ))}"
  : "${RMB_AGENT_PORT:=$(( 8101 + _slot_off ))}"
  : "${RMB_AGENT_PAGE_PORT_E1001:=$(( 3100 + _slot_off ))}"
  : "${RMB_AGENT_PAGE_PORT_E1002:=$(( 3101 + _slot_off ))}"
  : "${RMB_DB_PORT:=$(( 5500 + _slot_off ))}"
  : "${RMB_PG_CONTAINER:=rmb-postgres-$RMB_SLOT}"
  : "${RMB_DB_NAME:=rmb_edl_$(printf '%s' "$RMB_SLOT" | tr 'A-Z-' 'a-z_')}"
  export RMB_WEB_PORT RMB_AGENT_PORT RMB_AGENT_PAGE_PORT_E1001 RMB_AGENT_PAGE_PORT_E1002 \
         RMB_DB_PORT RMB_PG_CONTAINER RMB_DB_NAME
fi

if [ -z "${RMB_MAVEN_REPO_LOCAL:-}" ]; then
  RMB_MAVEN_REPO_LOCAL="$RMB_SLOT_ROOT/.m2-head"
fi
export RMB_MAVEN_REPO_LOCAL

case " ${MAVEN_OPTS:-} " in
  *" -Dmaven.repo.local="*) ;;
  *)
    MAVEN_OPTS="${MAVEN_OPTS:-} -Dmaven.repo.local=$RMB_MAVEN_REPO_LOCAL -Dmaven.repo.local.tail=$HOME/.m2/repository"
    export MAVEN_OPTS
    ;;
esac

# 进程是否属于本 checkout：命令行或工作目录命中 marker（jar 副本目录 / checkout 根）。
# 按端口兜底的 adopt / stop 靠它避免把别的 checkout 的进程当成自己的。
rmb_pid_belongs() {
  local pid=$1 marker=$2 cmd cwd
  cmd=$(ps -o command= -p "$pid" 2>/dev/null || true)
  case "$cmd" in *"$marker"*) return 0 ;; esac
  cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1 || true)
  [ "$cwd" = "$marker" ]
}
