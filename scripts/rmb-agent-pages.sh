#!/usr/bin/env bash
# rmb 两个测试用户的 agent 浏览器页面：张三（E1001 / 3080）与李四（E1002 / 3081）。
#
# 对应 DSH profile：rmb-agent-web（同一 profile 可并行多个实例，端口由命令行给）。
# 页面地址是 dsh web 启动时打印的「带登录 token 的启动 URL」：打开即自动登录该实例，
# 不需要 DSH 账号密码或 DeepSeek API key（模型调用沿用客户端已有配置）。
# 注意区分：URL 里的 token 是 DSH web 的登录 token；RMB_AGENT_TOKEN 是产品助手令牌，
# 由 rmb-agent-dev.sh token 签发、通过环境变量传给 dsh 进程；两者变化都要重启实例并重开页面。
#
# 用法：
#   scripts/rmb-agent-pages.sh open [all|e1001|e1002]     打开两个/一个页面
#   scripts/rmb-agent-pages.sh refresh [all|e1001|e1002]  重开最新启动 URL（不重启进程）
#   scripts/rmb-agent-pages.sh status                     端口、日志、URL、令牌到期
#   scripts/rmb-agent-pages.sh start [all|e1001|e1002]    启动缺失的实例并打开
#   scripts/rmb-agent-pages.sh restart [all|e1001|e1002]  重启实例（换 env/token 后用）
#   scripts/rmb-agent-pages.sh reissue [all|e1001|e1002]  重发令牌后重启并打开
#   scripts/rmb-agent-pages.sh stop [all|e1001|e1002]     停止实例
#   scripts/rmb-agent-pages.sh logs e1001|e1002           跟踪日志
#   scripts/rmb-agent-pages.sh doctor                     只读自检
#
# 沙箱：start/restart/reissue 会让 dsh 写 ~/.dsh/profiles/rmb-agent-web，agent 沙箱内会
# 报 EPERM。脚本检测到后打印终端命令；open/refresh/status 可在 agent 内执行。
#
# 安全：启动 URL 含登录 token，脚本只把它交给浏览器，不打印。

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[ -f "$ROOT/scripts/rmb-slot.sh" ] || { printf '错误: 缺少 scripts/rmb-slot.sh\n' >&2; exit 1; }
# 并行 worktree 隔离：按槽位给运行目录与端口默认值（见 scripts/rmb-slot.sh）
. "$ROOT/scripts/rmb-slot.sh"
APP="$ROOT/app"
RUN_DIR="${RMB_RUN_DIR:-/tmp/rmb-run}"
DEV_SCRIPT="$ROOT/scripts/rmb-agent-dev.sh"
DSH_PROFILE="${RMB_DSH_PROFILE:-rmb-agent-web}"
BACKEND_PORT="${RMB_AGENT_PORT:-8082}"

USERS=("e1001" "e1002")
NAMES=("张三" "李四")
ACCOUNTS=("E1001" "E1002")
PORTS=("${RMB_AGENT_PAGE_PORT_E1001:-3080}" "${RMB_AGENT_PAGE_PORT_E1002:-3081}")
LOGS=("$APP/logs/session-dsh-e1001.log" "$APP/logs/session-dsh-e1002.log")

info() { printf '%s\n' "$*"; }
warn() { printf '警告: %s\n' "$*" >&2; }
die() { printf '错误: %s\n' "$*" >&2; exit 1; }

port_listening() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }
# 端口没人听时 lsof 退出 1；pipefail 下会连带整个赋值失败，让 set -e 静默退出脚本。
# 所以这里显式吞掉失败状态：查不到就返回空 PID，由调用方按「未运行」处理。
pid_on_port() { lsof -nP -tiTCP:"$1" -sTCP:LISTEN 2>/dev/null | head -1 || true; }
alive() { [ -n "${1:-}" ] && kill -0 "$1" 2>/dev/null; }

log_mtime() {
  [ -f "$1" ] || { printf '%s' '-'; return; }
  date -r "$1" '+%m-%d %H:%M' 2>/dev/null || printf '%s' '-'
}

url_of() {
  local i=$1 urlfile log
  urlfile="$RUN_DIR/dsh-${USERS[$i]}.url"
  if [ -f "$urlfile" ]; then
    local saved
    saved=$(head -1 "$urlfile" 2>/dev/null || true)
    if [ -n "$saved" ]; then printf '%s\n' "$saved"; return 0; fi
  fi
  log=${LOGS[$i]}
  [ -f "$log" ] || return 1
  grep -Eo 'https?://(127\.0\.0\.1|localhost):[0-9]+/\?token=[^[:space:]]+' "$log" 2>/dev/null | tail -1
}

latest_url_of() {
  local i=$1 urlfile log url
  urlfile="$RUN_DIR/dsh-${USERS[$i]}.url"
  log=${LOGS[$i]}
  [ -f "$log" ] || return 1
  url=$(grep -Eo 'https?://(127\.0\.0\.1|localhost):[0-9]+/\?token=[^[:space:]]+' "$log" 2>/dev/null | tail -1 || true)
  [ -n "$url" ] || return 1
  umask 077
  printf '%s\n' "$url" > "$urlfile"
  chmod 600 "$urlfile"
  printf '%s\n' "$url"
}

meta_value() {
  local account=$1 key=$2
  sed -n "s/^${key}=//p" "$RUN_DIR/agent-$account.meta" 2>/dev/null | head -1
}

match_index() {
  case "${1:-all}" in
    all|ALL|"") printf '%s' '-1' ;;
    e1001|E1001|zhangsan|zhang|张三) printf '%s' '0' ;;
    e1002|E1002|lisi|li|李四) printf '%s' '1' ;;
    *) die "未知用户：$1（可用 all / e1001 / e1002）" ;;
  esac
}

targets_of() {
  local idx
  idx=$(match_index "${1:-all}")
  if [ "$idx" = "-1" ]; then printf '%s\n' 0 1; else printf '%s\n' "$idx"; fi
}

open_url() {
  if command -v open >/dev/null 2>&1; then
    open "$1"
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$1" >/dev/null 2>&1
  else
    die "找不到 open/xdg-open，无法打开浏览器"
  fi
}

open_one() {
  local i=$1 name=${NAMES[$i]} port=${PORTS[$i]} url
  if ! port_listening "$port"; then
    warn "${name}（${port}）未运行；在终端运行 scripts/rmb-agent-pages.sh start ${USERS[$i]}"
    return 1
  fi
  url=$(url_of "$i" || true)
  if [ -z "$url" ]; then
    warn "$name 的日志里没有启动 URL：${LOGS[$i]}"
    return 1
  fi
  open_url "$url"
  info "已打开 ${name}（${port}）"
}

cmd_open() {
  local failed=0 i
  for i in $(targets_of "${1:-all}"); do
    open_one "$i" || failed=1
  done
  if port_listening "$BACKEND_PORT"; then
    info "助手通道 $BACKEND_PORT 在运行"
  else
    warn "助手通道 $BACKEND_PORT 未运行；页面能打开但助手调用会失败（先 scripts/rmb-agent-dev.sh up）"
  fi
  return "$failed"
}

cmd_refresh() {
  local failed=0 i name port url
  for i in $(targets_of "${1:-all}"); do
    name=${NAMES[$i]}; port=${PORTS[$i]}
    if ! port_listening "$port"; then
      warn "${name}（${port}）未运行；在终端运行 scripts/rmb-agent-pages.sh start ${USERS[$i]}"
      failed=1
      continue
    fi
    url=$(latest_url_of "$i" || true)
    if [ -z "$url" ]; then
      warn "${name} 的日志里没有启动 URL：${LOGS[$i]}"
      failed=1
      continue
    fi
    open_url "$url"
    info "刷新 ${name}（${port}）：已重开最新启动 URL（不重启进程）"
  done
  return "$failed"
}

health_of() {
  local i=$1 name=${NAMES[$i]} port=${PORTS[$i]} listening url_ok log_at expiry scopes
  listening='no'; url_ok='no'; log_at=$(log_mtime "${LOGS[$i]}")
  port_listening "$port" && listening='yes'
  if [ -n "$(url_of "$i" || true)" ]; then
    if [ "$listening" = 'yes' ]; then url_ok='yes'; else url_ok='stale'; fi
  fi
  expiry=$(meta_value "${ACCOUNTS[$i]}" expiresAt)
  scopes=$(meta_value "${ACCOUNTS[$i]}" scopes)
  printf '%-6s %-6s %-5s %-6s %-4s %-4s %-18s %s\n' \
    "$name" "${ACCOUNTS[$i]}" "$port" "$listening" "$url_ok" "$log_at" "${expiry:--}" "${scopes:--}"
}

cmd_status() {
  printf '%-6s %-6s %-5s %-6s %-4s %-4s %-18s %s\n' 用户 账号 端口 监听 URL 日志 令牌到期 令牌范围
  local i
  for i in 0 1; do health_of "$i"; done
  if port_listening "$BACKEND_PORT"; then
    info "助手通道 ${BACKEND_PORT}：运行中"
  else
    warn "助手通道 ${BACKEND_PORT}：未运行"
  fi
}

stop_one() {
  local i=$1 name=${NAMES[$i]} port=${PORTS[$i]} user=${USERS[$i]} pidfile pid
  pidfile="$RUN_DIR/dsh-$user.pid"
  pid=$(cat "$pidfile" 2>/dev/null || true)
  alive "$pid" || pid=$(pid_on_port "$port")
  if alive "$pid"; then
    # 端口兜底可能落到别的 checkout 的 dsh 实例上：工作目录不是本 checkout 就不动它。
    if ! rmb_pid_belongs "$pid" "$ROOT"; then
      warn "${name}（${port}）：PID $pid 不属于本 checkout，不停止"
      return 0
    fi
    info "${name}（${port}）：停止 PID $pid"
    kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 1 20); do alive "$pid" || break; sleep 1; done
    alive "$pid" && kill -KILL "$pid" 2>/dev/null || true
  else
    info "${name}（${port}）：未运行"
  fi
  rm -f "$pidfile" "$RUN_DIR/dsh-$user.url"
}

start_one() {
  local i=$1 name=${NAMES[$i]} port=${PORTS[$i]} user=${USERS[$i]} account=${ACCOUNTS[$i]}
  local envfile="$RUN_DIR/agent-$account.env" log=${LOGS[$i]} pidfile="$RUN_DIR/dsh-$user.pid"
  local urlfile="$RUN_DIR/dsh-$user.url" dshlog="$RUN_DIR/dsh-$user.log"
  local url pid
  if port_listening "$port"; then
    local holder; holder=$(pid_on_port "$port")
    if [ -n "$holder" ] && ! rmb_pid_belongs "$holder" "$ROOT"; then
      die "${name}（${port}）：端口被其它 checkout 的实例占用（PID $holder）；请先在那个 checkout 停止它"
    fi
    info "${name}（${port}）：已在运行，跳过"
    return 0
  fi
  if [ ! -f "$envfile" ]; then
    if [ -x "$DEV_SCRIPT" ]; then
      info "${name}：缺少令牌 env，先签发 $account"
      "$DEV_SCRIPT" token --account "$account"
    else
      die "${name}：缺少 ${envfile}，且找不到 $DEV_SCRIPT"
    fi
  fi
  command -v dsh >/dev/null 2>&1 || die "找不到 dsh 命令"
  mkdir -p "$(dirname "$log")" "$RUN_DIR"
  # 每次启动用独立运行日志：旧进程的孤儿输出不会把上一次 URL 追加进来；
  # app/logs 下的文件名保留为指向本次运行日志的软链，tail/日志路径习惯不变。
  if [ -e "$log" ] || [ -L "$log" ]; then cp -f "$log" "$log.prev" 2>/dev/null || true; fi
  : > "$dshlog"
  rm -f "$log"
  ln -s "$dshlog" "$log"
  rm -f "$urlfile"
  info "${name}（${port}）：启动 $DSH_PROFILE"
  (
    set -a
    # shellcheck disable=SC1090
    . "$envfile"
    set +a
    # 身份标注：DSH 插件把这两个值钉进浏览器标题（「张三 E1001 · DSH」），
    # 并排调试时靠标题就能分出是哪个员工的页面。见 app/agent/dsh/index.js。
    export RMB_AGENT_ACCOUNT="$account"
    export RMB_AGENT_NAME="$name"
    cd "$ROOT"
    nohup dsh "$DSH_PROFILE" --port "$port" --no-open >> "$dshlog" 2>&1 &
    echo $! > "$pidfile"
  )
  pid=$(cat "$pidfile" 2>/dev/null || true)
  for _ in $(seq 1 60); do
    url=$(grep -Eo 'https?://(127\.0\.0\.1|localhost):[0-9]+/\?token=[^[:space:]]+' "$dshlog" 2>/dev/null | tail -1 || true)
    if port_listening "$port" && [ -n "$url" ]; then
      umask 077
      printf '%s\n' "$url" > "$urlfile"
      chmod 600 "$urlfile"
      info "${name}（${port}）：已就绪"
      return 0
    fi
    if [ -n "$pid" ] && ! alive "$pid" && ! port_listening "$port"; then
      break
    fi
    sleep 1
  done
  warn "${name}（${port}）：启动未就绪，日志尾部："
  tail -20 "$dshlog" 2>/dev/null | sed -E 's/token=[^ )]+/token=***/g' || true
  if grep -Eq 'EPERM|Operation not permitted' "$dshlog" 2>/dev/null; then
    warn "检测到沙箱阻止写 DSH profile（EPERM）。请在终端运行： scripts/rmb-agent-pages.sh restart ${USERS[$i]}"
  fi
  [ -n "$pid" ] && kill -TERM "$pid" 2>/dev/null || true
  rm -f "$pidfile" "$urlfile"
  return 1
}

cmd_start() {
  local failed=0 i
  for i in $(targets_of "${1:-all}"); do
    start_one "$i" || failed=1
  done
  cmd_open "${1:-all}" || true
  return "$failed"
}

cmd_restart() {
  local failed=0 i
  for i in $(targets_of "${1:-all}"); do
    stop_one "$i"
  done
  for i in $(targets_of "${1:-all}"); do
    start_one "$i" || failed=1
  done
  cmd_open "${1:-all}" || true
  if [ "$failed" -ne 0 ]; then
    warn "有实例未启动；若上方是 EPERM，请在终端重跑本命令"
    return 1
  fi
}

cmd_reissue() {
  local target=${1:-all} failed=0 i
  [ -x "$DEV_SCRIPT" ] || die "找不到 $DEV_SCRIPT"
  for i in $(targets_of "$target"); do
    info "重发 ${NAMES[$i]}（${ACCOUNTS[$i]}）令牌"
    "$DEV_SCRIPT" token --account "${ACCOUNTS[$i]}" || failed=1
  done
  [ "$failed" -eq 0 ] || die "令牌重发失败，未重启页面实例"
  cmd_restart "$target"
}

cmd_stop() {
  local i
  for i in $(targets_of "${1:-all}"); do stop_one "$i"; done
}

cmd_logs() {
  local target=${1:-e1001} idx
  idx=$(match_index "$target")
  [ "$idx" != "-1" ] || die "logs 需要指定 e1001 或 e1002"
  [ -f "${LOGS[$idx]}" ] || die "日志不存在：${LOGS[$idx]}"
  tail -f "${LOGS[$idx]}"
}

cmd_doctor() {
  local problems=0 i
  command -v dsh >/dev/null 2>&1 && info "ok   dsh：$(command -v dsh)" || { warn "找不到 dsh"; problems=$((problems + 1)); }
  command -v lsof >/dev/null 2>&1 && info "ok   lsof" || { warn "找不到 lsof"; problems=$((problems + 1)); }
  if port_listening "$BACKEND_PORT"; then info "ok   助手通道 $BACKEND_PORT 在运行"; else warn "助手通道 $BACKEND_PORT 未运行"; problems=$((problems + 1)); fi
  for i in 0 1; do
    if port_listening "${PORTS[$i]}"; then info "ok   ${NAMES[$i]} 页面端口 ${PORTS[$i]} 在监听"; else warn "${NAMES[$i]} 页面端口 ${PORTS[$i]} 未监听"; fi
    if [ -f "${LOGS[$i]}" ]; then info "ok   日志 ${LOGS[$i]}"; else warn "缺少日志 ${LOGS[$i]}"; fi
    if [ -f "$RUN_DIR/agent-${ACCOUNTS[$i]}.env" ]; then info "ok   ${ACCOUNTS[$i]} 令牌 env"; else warn "缺少 ${ACCOUNTS[$i]} 令牌 env（scripts/rmb-agent-dev.sh token --account ${ACCOUNTS[$i]}）"; problems=$((problems + 1)); fi
  done
  if [ -f "$HOME/.dsh/profiles/$DSH_PROFILE/package.json" ]; then
    info "ok   DSH profile：$DSH_PROFILE"
    if [ -e "$HOME/.dsh/profiles/$DSH_PROFILE/node_modules/dsh-rmb-agent" ]; then
      info "ok   rmb-agent 插件链接"
    else
      warn "profile 未链接 app/agent/dsh"; problems=$((problems + 1))
    fi
  else
    warn "找不到 DSH profile $DSH_PROFILE"; problems=$((problems + 1))
  fi
  if [ "$problems" -gt 0 ]; then warn "发现 $problems 个问题"; return 1; fi
  info "自检通过"
}

usage() {
  sed -n '2,30p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

main() {
  local cmd=${1:-help}
  shift || true
  case "$cmd" in
    open) cmd_open "${1:-all}" ;;
    refresh) cmd_refresh "${1:-all}" ;;
    status) cmd_status ;;
    start) cmd_start "${1:-all}" ;;
    restart) cmd_restart "${1:-all}" ;;
    reissue) cmd_reissue "${1:-all}" ;;
    stop) cmd_stop "${1:-all}" ;;
    logs) cmd_logs "${1:-e1001}" ;;
    doctor) cmd_doctor ;;
    help|-h|--help) usage ;;
    *) usage; die "未知命令：$cmd" ;;
  esac
}

main "$@"
