#!/usr/bin/env bash
# rmb agent-driven 开发环境：共享库 + 页面通道 + 助手通道 + 助手令牌。
#
# 设计意图：scripts/rmb-dev.sh 只负责进程；本脚本补上「构建检查、dev-confirm 模式、
# 令牌签发、运行目录清理、自检」这些 agent-driven 调试每天要做的事。
# 不负责两个 DSH agent 浏览器页面（见 scripts/rmb-agent-pages.sh）。
#
# 用法：
#   scripts/rmb-agent-dev.sh up [--build] [--no-confirm] [--account E1001]
#   scripts/rmb-agent-dev.sh down [--all]
#   scripts/rmb-agent-dev.sh restart [--build] [--no-confirm]
#   scripts/rmb-agent-dev.sh status
#   scripts/rmb-agent-dev.sh logs web|agent|db
#   scripts/rmb-agent-dev.sh token [--account E1001|E1002] [--scopes read,propose,confirm] [--ttl 86400]
#   scripts/rmb-agent-dev.sh smoke
#   scripts/rmb-agent-dev.sh ask "帮我申请 3500 元备用金"
#   scripts/rmb-agent-dev.sh reset [--run|--data|--all] [--yes]
#   scripts/rmb-agent-dev.sh build [--ui]
#   scripts/rmb-agent-dev.sh doctor
#   scripts/rmb-agent-dev.sh open
#   scripts/rmb-agent-dev.sh env [--account E1001|E1002]
#
# 约定：
#   RMB_RUN_DIR   运行目录，默认 /tmp/rmb-run（日志、jar 副本、pid、令牌 env）
#   RMB_PG_CONTAINER  PostgreSQL 容器，默认 rmb-postgres
#   RMB_DB_PORT       PostgreSQL 端口，默认 5433
#   RMB_DB_NAME       数据库名，默认 rmb_edl
#   RMB_DB_USER       PostgreSQL 用户，默认 postgres
#   RMB_DB_PASSWORD   PostgreSQL 密码，默认 postgres
#   RMB_AGENT_TOKEN_TTL  令牌有效期秒数，默认 86400（开发库）
#
# 安全：令牌明文只写入 600 权限的 env 文件，不打印；不要把它贴进聊天或提交。

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[ -f "$ROOT/scripts/rmb-slot.sh" ] || { printf '错误: 缺少 scripts/rmb-slot.sh\n' >&2; exit 1; }
# 并行 worktree 隔离：按槽位给运行目录、端口、数据库与 Maven 本地仓库默认值（见 scripts/rmb-slot.sh）
. "$ROOT/scripts/rmb-slot.sh"
APP="$ROOT/app"
DEV_SCRIPT="$ROOT/scripts/rmb-dev.sh"
RUN_DIR="${RMB_RUN_DIR:-/tmp/rmb-run}"
STAGE="$RUN_DIR/jars"
DB_CONTAINER="${RMB_PG_CONTAINER:-rmb-postgres}"
DB_PORT="${RMB_DB_PORT:-5433}"
DB_NAME="${RMB_DB_NAME:-rmb_edl}"
DB_USER="${RMB_DB_USER:-postgres}"
DB_PASSWORD="${RMB_DB_PASSWORD:-postgres}"
# 子进程 scripts/rmb-dev.sh 也读同一组 RMB_* 覆盖项。
export RMB_PG_CONTAINER="$DB_CONTAINER" RMB_DB_PORT="$DB_PORT" RMB_DB_NAME="$DB_NAME" \
       RMB_DB_USER="$DB_USER" RMB_DB_PASSWORD="$DB_PASSWORD"
WEB_PORT="${RMB_WEB_PORT:-8081}"
AGENT_PORT="${RMB_AGENT_PORT:-8082}"
WEB_BASE="http://127.0.0.1:$WEB_PORT"
AGENT_BASE="http://127.0.0.1:$AGENT_PORT"
TOKEN_TTL="${RMB_AGENT_TOKEN_TTL:-86400}"

WEB_JAR="$APP/web/server/target/rmb-web.jar"
AGENT_JAR="$APP/agent/server/target/rmb-agent.jar"

info() { printf '%s\n' "$*"; }
warn() { printf '警告: %s\n' "$*" >&2; }
die() { printf '错误: %s\n' "$*" >&2; exit 1; }

need() { command -v "$1" >/dev/null 2>&1 || die "找不到命令：$1"; }

port_listening() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }
# 端口没人听时 lsof 退出 1；pipefail 下会连带整个赋值失败，让 set -e 静默退出脚本。
pid_on_port() { lsof -nP -tiTCP:"$1" -sTCP:LISTEN 2>/dev/null | head -1 || true; }
alive() { [ -n "${1:-}" ] && kill -0 "$1" 2>/dev/null; }

wait_port() {
  local port=$1 timeout=${2:-40} i
  for i in $(seq 1 "$timeout"); do
    port_listening "$port" && return 0
    sleep 1
  done
  return 1
}

wait_http() {
  local url=$1 timeout=${2:-60} i code
  for i in $(seq 1 "$timeout"); do
    code=$(curl -s -o /dev/null --noproxy '*' --max-time 2 -w '%{http_code}' "$url" 2>/dev/null || true)
    [ "$code" = "200" ] && return 0
    sleep 1
  done
  return 1
}

stop_agent_only() {
  local pid
  pid=$(cat "$RUN_DIR/agent.pid" 2>/dev/null || true)
  alive "$pid" || pid=$(pid_on_port "$AGENT_PORT")
  if alive "$pid"; then
    # 端口兜底可能落到别的 checkout 的进程上：不属于本 checkout 就不动它。
    if ! rmb_pid_belongs "$pid" "$STAGE"; then
      warn "助手通道端口 $AGENT_PORT 上的 PID $pid 不属于本 checkout，不重启"
      return 0
    fi
    info "助手通道：重启以切换 dev-confirm 模式（PID ${pid}）"
    kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 1 20); do alive "$pid" || break; sleep 1; done
    alive "$pid" && kill -KILL "$pid" 2>/dev/null || true
  fi
  rm -f "$RUN_DIR/agent.pid"
}

default_scopes() {
  if [ "${1:-true}" = "true" ]; then
    printf 'read,propose,confirm'
  else
    printf 'read,propose'
  fi
}

# 开发种子账号的约定密码；已有库改过密码时用 --password 或 RMB_AGENT_PASSWORD 覆盖。
default_password() {
  case "$1" in
    E1001) printf 'E1001dev1' ;;
    E1002) printf 'E1002dev2' ;;
    *) printf '' ;;
  esac
}

# 登录页面通道并签发一张助手令牌；只输出 token<TAB>tokenId<TAB>expiresAt<TAB>scopes。
issue_token_line() {
  local account=$1 scopes=$2 ttl=$3 password=$4
  local cookie body code line json_scopes scope
  local -a scope_list
  cookie=$(mktemp "${TMPDIR:-/tmp}/rmb-cookie.XXXXXX")
  body=$(mktemp "${TMPDIR:-/tmp}/rmb-body.XXXXXX")
  cleanup_token_tmp() { rm -f "$cookie" "$body"; }

  code=$(curl -sS --noproxy '*' -c "$cookie" -o "$body" -w '%{http_code}' \
    -H 'Content-Type: application/json' \
    --data "{\"accountId\":\"$account\",\"password\":\"$password\"}" \
    "$WEB_BASE/api/auth/login" || true)
  if [ "$code" != "200" ]; then
    warn "登录 $account 失败（HTTP ${code}）：$(tr -d '\n' < "$body" | head -c 300)"
    cleanup_token_tmp
    return 1
  fi

  json_scopes=""
  IFS=',' read -ra scope_list <<< "$scopes"
  for scope in "${scope_list[@]}"; do
    scope=${scope// /}
    [ -n "$scope" ] || continue
    json_scopes+="\"$scope\","
  done
  json_scopes=${json_scopes%,}

  code=$(curl -sS --noproxy '*' -b "$cookie" -o "$body" -w '%{http_code}' \
    -H 'Content-Type: application/json' \
    -H 'X-Requested-With: XMLHttpRequest' \
    --data "{\"scopes\":[$json_scopes],\"ttlSeconds\":$ttl,\"agentSessionId\":\"rmb-agent-dev-$account\"}" \
    "$WEB_BASE/api/agent-tokens" || true)
  if [ "$code" != "200" ]; then
    warn "签发 $account 令牌失败（HTTP ${code}）：$(tr -d '\n' < "$body" | head -c 300)"
    cleanup_token_tmp
    return 1
  fi

  line=$(python3 - "$body" <<'PY'
import json, sys
with open(sys.argv[1], encoding='utf-8') as f:
    d = json.load(f)
print("\t".join([
    d.get('token', ''),
    d.get('tokenId', ''),
    d.get('expiresAt', ''),
    ",".join(d.get('scopes', [])),
]))
PY
)
  [ -n "$line" ] || { warn "令牌响应缺少 token"; cleanup_token_tmp; return 1; }
  cleanup_token_tmp
  printf '%s\n' "$line"
}

save_token() {
  local account=$1 scopes=$2 ttl=$3 password=$4
  local line token token_id expires scopes_out envfile metafile
  need curl
  need python3
  [ -n "$password" ] || password=$(default_password "$account")
  [ -n "$password" ] || die "未提供 $account 的密码（--password 或 RMB_AGENT_PASSWORD）"
  line=$(issue_token_line "$account" "$scopes" "$ttl" "$password") || return 1
  IFS=$'\t' read -r token token_id expires scopes_out <<< "$line"
  [ -n "$token" ] || die "签发令牌失败：响应中没有 token"

  mkdir -p "$RUN_DIR"
  envfile="$RUN_DIR/agent-$account.env"
  metafile="$RUN_DIR/agent-$account.meta"
  umask 077
  {
    printf "export RMB_AGENT_BASE='%s'\n" "$AGENT_BASE"
    printf "export RMB_AGENT_TOKEN='%s'\n" "$token"
  } > "$envfile"
  {
    printf 'account=%s\n' "$account"
    printf 'tokenId=%s\n' "$token_id"
    printf 'scopes=%s\n' "$scopes_out"
    printf 'expiresAt=%s\n' "$expires"
  } > "$metafile"
  chmod 600 "$envfile" "$metafile"
  if [ "$account" = "E1001" ]; then
    ln -sfn "$envfile" "$RUN_DIR/agent.env"
  fi
  info "已签发 $account 令牌：scopes=$scopes_out  expiresAt=$expires"
  info "env：${envfile}（权限 600；不打印明文）"
}

cmd_build() {
  local with_ui=false
  while [ $# -gt 0 ]; do
    case "$1" in
      --ui) with_ui=true ;;
      -h|--help) usage; exit 0 ;;
      *) die "build 未知参数：$1" ;;
    esac
    shift
  done
  info "==> 构建域库（domain/build.sh）"
  ( cd "$ROOT/domain" && ./build.sh )
  info "==> 构建应用（mvn package -DskipTests）"
  ( cd "$ROOT" && mvn package -DskipTests )
  if $with_ui; then
    info "==> 构建页面（npm run build）并拷贝到 server static"
    ( cd "$APP/web/ui" && npm run build )
    rm -rf "$APP/web/server/src/main/resources/static"/*
    mkdir -p "$APP/web/server/src/main/resources/static"
    cp -R "$APP/web/ui/dist/." "$APP/web/server/src/main/resources/static/"
  fi
  info "构建完成"
}

cmd_up() {
  local build=false confirm=true in_chat=false account=E1001
  # 上次记录的模式优先：会话内确认（A 档）与直连确认互斥，显式参数可覆盖
  if [ "$(cat "$RUN_DIR/agent.confirm-in-chat" 2>/dev/null || true)" = "true" ]; then
    in_chat=true; confirm=false
  fi
  while [ $# -gt 0 ]; do
    case "$1" in
      --build) build=true ;;
      --confirm) confirm=false; in_chat=false ;;
      --no-confirm) confirm=false; in_chat=false ;;
      --confirm-in-chat) in_chat=true; confirm=false ;;
      --account) shift; account=${1:-} ;;
      -h|--help) usage; exit 0 ;;
      *) die "up 未知参数：$1" ;;
    esac
    shift
  done
  [ -n "$account" ] || die "--account 不能为空"

  local force_restart=false
  if $build; then
    cmd_build
    force_restart=true
  fi
  if [ ! -f "$WEB_JAR" ] || [ ! -f "$AGENT_JAR" ]; then
    warn "构建产物缺失，先执行构建（可用 up --build 跳过自动判断）"
    cmd_build
  fi

  mkdir -p "$RUN_DIR"
  local current stale=0
  current=$(cat "$RUN_DIR/agent.confirm" 2>/dev/null || true)
  if port_listening "$AGENT_PORT" && [ "$current" != "$confirm" ]; then
    stop_agent_only
  fi

  # 构建产物比运行副本新时重启，避免“端口在听、跑旧代码”；--build 一定重启。
  local any_running=false
  if port_listening "$WEB_PORT" || port_listening "$AGENT_PORT"; then any_running=true; fi
  "$DEV_SCRIPT" status >/dev/null 2>&1 || stale=$?
  if $any_running && { [ "$stale" -ne 0 ] || $force_restart; }; then
    info "==> 检测到构建产物变化，重启两个通道以加载最新代码（dev-confirm=${confirm}）"
    RMB_AGENT_DEV_CONFIRM="$confirm" RMB_AGENT_CONFIRM_IN_CHAT="$in_chat" "$DEV_SCRIPT" stop
    RMB_AGENT_DEV_CONFIRM="$confirm" RMB_AGENT_CONFIRM_IN_CHAT="$in_chat" "$DEV_SCRIPT" start
  else
    info "==> 启动共享库 / 页面通道 / 助手通道（dev-confirm=${confirm}）"
    RMB_AGENT_DEV_CONFIRM="$confirm" RMB_AGENT_CONFIRM_IN_CHAT="$in_chat" "$DEV_SCRIPT" start
  fi
  printf '%s' "$confirm" > "$RUN_DIR/agent.confirm"
  printf '%s' "$in_chat" > "$RUN_DIR/agent.confirm-in-chat"

  save_token "$account" "$(default_scopes "$confirm")" "$TOKEN_TTL" \
    "${RMB_AGENT_PASSWORD:-}"

  info ""
  info "页面通道  $WEB_BASE/"
  info "助手通道  $AGENT_BASE/"
  info "令牌 env  $RUN_DIR/agent-$account.env"
  info "下一步    source $RUN_DIR/agent-$account.env && dsh rmb-agent \"...\""
  info "          scripts/rmb-agent-pages.sh open   # 两个测试用户的 agent 页面"
  cmd_status || true
}

cmd_down() {
  "$DEV_SCRIPT" stop "$@"
}

cmd_restart() {
  local build=false confirm=true in_chat=false
  if [ "$(cat "$RUN_DIR/agent.confirm-in-chat" 2>/dev/null || true)" = "true" ]; then
    in_chat=true; confirm=false
  fi
  while [ $# -gt 0 ]; do
    case "$1" in
      --build) build=true ;;
      --confirm) confirm=false; in_chat=false ;;
      --no-confirm) confirm=false; in_chat=false ;;
      --confirm-in-chat) in_chat=true; confirm=false ;;
      -h|--help) usage; exit 0 ;;
      *) die "restart 未知参数：$1" ;;
    esac
    shift
  done
  if $build; then
    cmd_build
  fi
  mkdir -p "$RUN_DIR"
  local current
  current=$(cat "$RUN_DIR/agent.confirm" 2>/dev/null || true)
  if port_listening "$AGENT_PORT" && [ "$current" != "$confirm" ]; then
    stop_agent_only
  fi
  RMB_AGENT_DEV_CONFIRM="$confirm" RMB_AGENT_CONFIRM_IN_CHAT="$in_chat" "$DEV_SCRIPT" stop || true
  RMB_AGENT_DEV_CONFIRM="$confirm" RMB_AGENT_CONFIRM_IN_CHAT="$in_chat" "$DEV_SCRIPT" start
  printf '%s' "$confirm" > "$RUN_DIR/agent.confirm"
  printf '%s' "$in_chat" > "$RUN_DIR/agent.confirm-in-chat"
  info "已重启（dev-confirm=${confirm}）；令牌 env 未变，换 token 请运行 token 命令"
  cmd_status || true
}

cmd_status() {
  local rc=0
  "$DEV_SCRIPT" status || rc=$?
  if [ "$(cat "$RUN_DIR/agent.confirm-in-chat" 2>/dev/null || true)" = "true" ]; then
    info "确认模式：会话内确认（首次返回摘要，员工认可后带 X-RMB-Confirm 重试；仅限本地联调）"
  elif [ -f "$RUN_DIR/agent.confirm" ]; then
    info "确认模式：直连确认（dev-direct-confirm=$(cat "$RUN_DIR/agent.confirm")，仅限本地调试）"
  else
    info "确认模式：未记录（默认按页面确认；下次 up 会按当前参数设置）"
  fi
  local account meta expires scopes
  for account in E1001 E1002; do
    meta="$RUN_DIR/agent-$account.meta"
    if [ -f "$meta" ]; then
      expires=$(sed -n 's/^expiresAt=//p' "$meta" | head -1)
      scopes=$(sed -n 's/^scopes=//p' "$meta" | head -1)
      info "令牌 ${account}：$scopes  到期 $expires"
    fi
  done
  return "$rc"
}

cmd_logs() {
  "$DEV_SCRIPT" logs "$@"
}

cmd_token() {
  local account=E1001 scopes="" ttl="$TOKEN_TTL" password="${RMB_AGENT_PASSWORD:-}"
  while [ $# -gt 0 ]; do
    case "$1" in
      --account) shift; account=${1:-} ;;
      --scopes) shift; scopes=${1:-} ;;
      --ttl) shift; ttl=${1:-} ;;
      --password) shift; password=${1:-} ;;
      -h|--help) usage; exit 0 ;;
      *) die "token 未知参数：$1" ;;
    esac
    shift
  done
  [ -n "$account" ] || die "--account 不能为空"
  [ -n "$ttl" ] || die "--ttl 不能为空"
  if [ -z "$scopes" ]; then
    local confirm
    confirm=$(cat "$RUN_DIR/agent.confirm" 2>/dev/null || echo true)
    scopes=$(default_scopes "$confirm")
  fi
  save_token "$account" "$scopes" "$ttl" "$password"
}

cmd_smoke() {
  local envfile="$RUN_DIR/agent-E1001.env"
  [ -f "$envfile" ] || die "缺少 ${envfile}；先运行 up 或 token --account E1001"
  need node
  # shellcheck disable=SC1090
  source "$envfile"
  ( cd "$APP/agent/dsh" && RMB_AGENT_BASE="$RMB_AGENT_BASE" RMB_AGENT_TOKEN="$RMB_AGENT_TOKEN" node smoke.mjs )
}

cmd_ask() {
  local prompt=""
  while [ $# -gt 0 ]; do
    case "$1" in
      -h|--help) usage; exit 0 ;;
      *) prompt+="${prompt:+ }$1" ;;
    esac
    shift
  done
  [ -n "$prompt" ] || die "ask 需要提示词，例如：ask \"帮我申请 3500 元备用金\""
  local envfile="${RMB_AGENT_ENV:-$RUN_DIR/agent-E1001.env}"
  [ -f "$envfile" ] || die "缺少 ${envfile}；先运行 up 或 token"
  need dsh
  # shellcheck disable=SC1090
  source "$envfile"
  ( cd "$ROOT" && RMB_AGENT_BASE="$RMB_AGENT_BASE" RMB_AGENT_TOKEN="$RMB_AGENT_TOKEN" dsh rmb-agent "$prompt" )
}

# 停两个通道后删除运行目录；PostgreSQL 容器与数据库保留。
reset_run() {
  "$DEV_SCRIPT" stop
  rm -rf "$RUN_DIR"
  info "已删除运行目录：${RUN_DIR}（PostgreSQL 容器 $DB_CONTAINER 与数据库 $DB_NAME 保留）"
}

reset_data() {
  local yes=$1
  if ! $yes; then
    if [ -t 0 ]; then
      printf '将删除并重建 PostgreSQL 数据库 %s（容器 %s），确认？[y/N] ' "$DB_NAME" "$DB_CONTAINER" >&2
      local ans
      read -r ans
      case "$ans" in
        y|Y|yes|YES) ;;
        *) die "已取消" ;;
      esac
    else
      die "清库需要 --yes（非交互环境不猜测）"
    fi
  fi
  "$DEV_SCRIPT" stop || true
  "$DEV_SCRIPT" db-reset
  rm -rf "$RUN_DIR"
  info "已重建 PostgreSQL 数据库：${DB_NAME}（容器 ${DB_CONTAINER}）"
  info "容器与其它数据库保留；下次 up 会自动建表并播种"
}

cmd_reset() {
  local target=run yes=false
  while [ $# -gt 0 ]; do
    case "$1" in
      --run) target=run ;;
      --data) target=data ;;
      --all) target=all ;;
      --yes|-y) yes=true ;;
      -h|--help) usage; exit 0 ;;
      *) die "reset 未知参数：$1" ;;
    esac
    shift
  done
  case "$target" in
    run) reset_run ;;
    data) reset_data "$yes" ;;
    all) reset_run; reset_data "$yes" ;;
    *) die "reset 目标未知：$target" ;;
  esac
}

cmd_doctor() {
  local problems=0
  check_cmd() {
    if command -v "$1" >/dev/null 2>&1; then
      info "ok   $1：$(command -v "$1")"
    else
      warn "缺少 $1"; problems=$((problems + 1))
    fi
  }
  check_port() {
    if port_listening "$1"; then info "ok   端口 $1 在监听"; else warn "端口 $1 未监听"; problems=$((problems + 1)); fi
  }
  for c in java mvn node npm curl lsof python3 dsh docker; do check_cmd "$c"; done
  check_cmd open
  for p in "$DB_PORT" "$WEB_PORT" "$AGENT_PORT"; do check_port "$p"; done
  for p in "${RMB_AGENT_PAGE_PORT_E1001:-3080}" "${RMB_AGENT_PAGE_PORT_E1002:-3081}"; do
    if port_listening "$p"; then info "ok   agent 页面端口 $p 在监听"; else warn "agent 页面端口 $p 未监听（可在终端运行 scripts/rmb-agent-pages.sh restart）"; fi
  done
  for f in "$WEB_JAR" "$AGENT_JAR"; do
    if [ -f "$f" ]; then info "ok   构建产物 $f"; else warn "缺少构建产物 $f"; problems=$((problems + 1)); fi
  done
  if command -v docker >/dev/null 2>&1; then
    local running
    running=$(docker inspect -f '{{.State.Running}}' "$DB_CONTAINER" 2>/dev/null || true)
    if [ "$running" = "true" ]; then
      info "ok   PostgreSQL 容器：${DB_CONTAINER}（${DB_PORT}）"
      if docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -tAc 'select 1' >/dev/null 2>&1; then
        info "ok   数据库：$DB_NAME"
      else
        warn "数据库 $DB_NAME 尚不存在（首次 up 会创建）"
      fi
    else
      warn "PostgreSQL 容器 $DB_CONTAINER 未运行"
      problems=$((problems + 1))
    fi
  else
    warn "找不到 docker"; problems=$((problems + 1))
  fi
  if [ -f "$HOME/.dsh/profiles/rmb-agent-web/package.json" ]; then
    info "ok   DSH profile：rmb-agent-web"
    if [ -e "$HOME/.dsh/profiles/rmb-agent-web/node_modules/dsh-rmb-agent" ]; then
      info "ok   rmb-agent 插件链接：$(readlink "$HOME/.dsh/profiles/rmb-agent-web/node_modules/dsh-rmb-agent" 2>/dev/null || echo present)"
    else
      warn "rmb-agent-web profile 未链接 app/agent/dsh"; problems=$((problems + 1))
    fi
  else
    warn "找不到 DSH profile rmb-agent-web"; problems=$((problems + 1))
  fi
  local account
  for account in E1001 E1002; do
    if [ -f "$RUN_DIR/agent-$account.env" ]; then info "ok   $account 令牌 env 存在"; else warn "$account 令牌 env 不存在"; fi
  done
  if [ "$problems" -gt 0 ]; then
    warn "发现 $problems 个问题（部分可在终端处理后重试）"
    return 1
  fi
  info "自检通过"
}

cmd_env() {
  local account=E1001
  while [ $# -gt 0 ]; do
    case "$1" in
      --account) shift; account=${1:-} ;;
      -h|--help) usage; exit 0 ;;
      *) die "env 未知参数：$1" ;;
    esac
    shift
  done
  local envfile="$RUN_DIR/agent-$account.env"
  [ -f "$envfile" ] || die "缺少 $envfile"
  info "source $envfile"
}

cmd_open() {
  local url="$WEB_BASE/"
  if command -v open >/dev/null 2>&1; then
    open "$url"
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$url" >/dev/null 2>&1
  else
    printf '%s\n' "$url"
  fi
  info "已打开页面通道：$url"
}

usage() {
  sed -n '2,30p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

main() {
  local cmd=${1:-help}
  shift || true
  case "$cmd" in
    up) cmd_up "$@" ;;
    down) cmd_down "$@" ;;
    restart) cmd_restart "$@" ;;
    status) cmd_status "$@" ;;
    logs) cmd_logs "$@" ;;
    token) cmd_token "$@" ;;
    smoke) cmd_smoke "$@" ;;
    ask) cmd_ask "$@" ;;
    reset) cmd_reset "$@" ;;
    build) cmd_build "$@" ;;
    doctor) cmd_doctor "$@" ;;
    open) cmd_open "$@" ;;
    env) cmd_env "$@" ;;
    help|-h|--help) usage ;;
    *) usage; die "未知命令：$cmd" ;;
  esac
}

main "$@"
