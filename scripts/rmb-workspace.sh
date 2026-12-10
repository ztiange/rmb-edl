#!/usr/bin/env bash
# 工作台验证环境的一键起停与健康巡检。
#
# 为什么需要它：这套环境由五个进程拼起来（PostgreSQL、页面通道、助手通道、两个 DSH 工作台实例），
# 后台作业会被环境回收，掉一个就看不出是"功能坏了"还是"服务没起"。这个脚本只做一件事：
# 把"哪些在听、哪个掉了、怎么补"变成一条命令。
#
# 用法：
#   scripts/rmb-workspace.sh status        看五个部件是否在听 + 两个工作台入口地址
#   scripts/rmb-workspace.sh start         缺什么起什么（幂等，不会重启在跑的）
#   scripts/rmb-workspace.sh watch [秒]    每 N 秒巡检一次，掉了就补（默认 15 秒）
#   scripts/rmb-workspace.sh stop          停两个工作台实例（不动数据库与业务通道）
#   scripts/rmb-workspace.sh reissue [E1001|E1002|all]
#                                          重签助手令牌并重启对应实例（令牌过期/撤销后的恢复路径）
#
# 约定：
#   - 端口与数据库名来自 scripts/rmb-slot.sh（worktree 隔离），不写死；
#   - 助手令牌按账号签发，缓存在 $RMB_WS_STATE/tokens/，过期（默认 24h）后自动重签；
#   - DSH 实例的入口 URL 带一次性 token，每次重启都会变，脚本把最新地址写进 state/urls.txt；
#   - 工作区目录是启动配置：RMB_WORKSPACE_DIR（绝对路径）给两个实例共用的工作区，
#     RMB_WORKSPACE_DIR_E1001 / RMB_WORKSPACE_DIR_E1002 按账号覆盖。未配置时实例照常起，
#     但工作台会明说「未配置工作区」并不新建会话（不静默落到仓库根）。
#   - 实例以只读沙箱启动（DSH_PERMISSION_MODE=read-only）；bash 每条命令仍要员工在会话里批准。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
. "$ROOT/scripts/rmb-slot.sh"

RUN_DIR="${RMB_RUN_DIR:-/tmp/rmb-run}"
STATE="${RMB_WS_STATE:-$RUN_DIR/workspace}"
APP="$ROOT/app"
DB_CONTAINER="${RMB_PG_CONTAINER:-rmb-postgres}"
DB_PORT="${RMB_DB_PORT:-5433}"
DB_NAME="${RMB_DB_NAME:-rmb_edl}"
WEB_PORT="${RMB_WEB_PORT:-8081}"
AGENT_PORT="${RMB_AGENT_PORT:-8082}"
API_BASE="http://127.0.0.1:$AGENT_PORT"
WEB_BASE="http://127.0.0.1:$WEB_PORT"
PROFILE="${RMB_WS_PROFILE:-rmb-workspace}"
# 工作区启动配置（见文件头「约定」）
WORKSPACE_DIR="${RMB_WORKSPACE_DIR:-}"
# 两个工作台实例：一个申请人、一个审批人/出纳（本机单用户模型下每人一个实例）
INSTANCES=("E1001:5810:张三:E1001dev1" "E1002:5801:李四:E1002dev2")

mkdir -p "$STATE/tokens"

info() { printf '%s\n' "$*"; }
warn() { printf '⚠️  %s\n' "$*" >&2; }

listening() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }
pid_of() { lsof -nP -tiTCP:"$1" -sTCP:LISTEN 2>/dev/null | head -1; }

# 停一个实例并等端口真正释放；host 只从进程环境读令牌，重签必须重启进程
stop_instance() {
  local port="$1" pid
  pid="$(pid_of "$port")"
  [ -n "$pid" ] || return 0
  kill "$pid" 2>/dev/null || true
  for _ in $(seq 1 20); do listening "$port" || return 0; sleep 0.5; done
  kill -9 "$pid" 2>/dev/null || true
  listening "$port" || return 0
  warn "端口 ${port} 仍未释放（PID ${pid}）"
  return 1
}

# 一个部件是否"真的能用"：端口在听，且业务端点给出预期状态码（不是 5xx/000）
http_code() { curl -s -o /dev/null --noproxy '*' --max-time 3 -w '%{http_code}' "$1" 2>/dev/null || true; }

# ---------- 令牌 ----------
# 用页面通道登录 → 签发/复用助手令牌。令牌文件里存 token 与天数；过期就重签。
token_for() {
  local account="$1" password="$2"
  local file="$STATE/tokens/$account.token"
  if [ -f "$file" ]; then
    local token expires
    token="$(sed -n 1p "$file")"
    expires="$(sed -n 2p "$file")"
    if [ -n "$token" ] && [ -n "$expires" ] && [ "$(date +%s)" -lt "$expires" ] \
      && [ "$(http_code "$API_BASE/api/agent/work" | head -c 1)" != "" ]; then
      # 令牌是否仍被接受：用一次只读接口探一下
      local code
      code="$(curl -s -o /dev/null --noproxy '*' --max-time 3 -w '%{http_code}' \
        -H "authorization: Bearer $token" "$API_BASE/api/agent/me" || true)"
      if [ "$code" = "200" ]; then
        printf '%s' "$token"
        return 0
      fi
    fi
  fi
  local jar="$STATE/tokens/$account.cookies"
  rm -f "$jar"
  if ! curl -s --noproxy '*' -c "$jar" -o /dev/null --max-time 5 \
    -H 'content-type: application/json' \
    -d "{\"accountId\":\"$account\",\"password\":\"$password\"}" \
    "$WEB_BASE/api/auth/login"; then
    return 1
  fi
  local body
  body="$(curl -s --noproxy '*' -b "$jar" --max-time 5 \
    -H 'content-type: application/json' -H 'X-Requested-With: XMLHttpRequest' \
    -d '{"scopes":["read","propose"],"agentSessionId":"dsh-workspace"}' \
    "$WEB_BASE/api/agent-tokens" || true)"
  local token
  token="$(printf '%s' "$body" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')"
  [ -n "$token" ] || return 1
  printf '%s\n%s\n' "$token" "$(( $(date +%s) + 20 * 3600 ))" > "$file"
  printf '%s' "$token"
}

# ---------- 各部件 ----------
start_db() {
  if listening "$DB_PORT"; then return 0; fi
  if docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$DB_CONTAINER"; then
    info "共享库：容器在但端口没听，等待…"
  else
    info "共享库：启动容器 $DB_CONTAINER"
    docker start "$DB_CONTAINER" >/dev/null 2>&1 || {
      warn "容器 $DB_CONTAINER 不存在，交给 rmb-dev.sh 创建"
      (cd "$ROOT" && bash scripts/rmb-dev.sh db-start) >/dev/null 2>&1 || true
    }
  fi
  for _ in $(seq 1 30); do listening "$DB_PORT" && return 0; sleep 1; done
  warn "共享库没起来（${DB_PORT}）"
  return 1
}

# 助手通道单独拉：不走 rmb-dev.sh 的整链等待（它对 /login 的就绪判断会误报，一误报就整链中止）
start_agent_direct() {
  local jar="$RUN_DIR/jars/agent.jar"
  [ -f "$jar" ] || jar="$APP/agent/server/target/rmb-agent.jar"
  if [ ! -f "$jar" ]; then
    warn "找不到助手通道 jar（先跑 mvn package）"
    return 1
  fi
  mkdir -p "$RUN_DIR/jars"
  # 复制到运行目录再跑：target 里的 jar 被重建时不影响在跑的进程
  case "$jar" in
    "$RUN_DIR"/jars/*) : ;;
    *) cp -f "$jar" "$RUN_DIR/jars/agent.jar"; jar="$RUN_DIR/jars/agent.jar" ;;
  esac
  info "助手通道：直接拉起（${jar}）"
  ( cd "$RUN_DIR" && RMB_AGENT_CONFIRM_IN_CHAT="${RMB_AGENT_CONFIRM_IN_CHAT:-true}" \
      nohup java -Dhibernate.auto_quote_keyword=true -jar "$jar" \
      --server.port="$AGENT_PORT" \
      --db.driver=org.postgresql.Driver \
      --db.url="jdbc:postgresql://127.0.0.1:$DB_PORT/$DB_NAME" \
      --db.user=postgres --db.password=postgres --db.ddl=update \
      >> "$RUN_DIR/agent.log" 2>&1 & )
  for _ in $(seq 1 40); do listening "$AGENT_PORT" && return 0; sleep 1; done
  warn "助手通道没起来，见 $RUN_DIR/agent.log"
  return 1
}

# 页面通道需要 rmb-dev.sh 的种子与静态资源；只在这一半缺失时才叫它
start_web_via_dev() {
  info "页面通道：调用 scripts/rmb-dev.sh start"
  ( cd "$ROOT" && timeout 180 bash scripts/rmb-dev.sh start >/dev/null 2>&1 || true )
  for _ in $(seq 1 30); do listening "$WEB_PORT" && return 0; sleep 1; done
  warn "页面通道没起来，见 $RUN_DIR/web.log"
  return 1
}

start_channels() {
  local failed=0
  listening "$WEB_PORT" || start_web_via_dev || failed=1
  listening "$AGENT_PORT" || start_agent_direct || failed=1
  return "$failed"
}

# 一个 DSH 工作台实例：account:port:name:password
start_instance() {
  local spec="$1"
  local account="${spec%%:*}"; local rest="${spec#*:}"
  local port="${rest%%:*}"; rest="${rest#*:}"
  local name="${rest%%:*}"
  local password="${rest#*:}"
  # 隔离 home 可用环境变量指定（换 worktree 或想沿用旧 home 时用得上）
  local home
  local home_var="RMB_WS_HOME_$account"
  home="${!home_var:-}"
  [ -n "$home" ] || home="$STATE/home-$account"
  local log="$STATE/dsh-$account.log"

  if listening "$port"; then
    return 0
  fi
  local token
  token="$(token_for "$account" "$password")" || { warn "${account}：拿不到助手令牌"; return 1; }

  # 首次：用隔离 home 初始化 profile，再把本仓库插件 link 进去
  if [ ! -d "$home/profiles/$PROFILE" ]; then
    info "${account}：初始化隔离 profile（${home}）"
    mkdir -p "$home/profiles"
    ( cd "$ROOT" && DSH_HOME="$home" dsh "$PROFILE" --from-default-profile web --dump-config >/dev/null 2>&1 ) || true
    ( cd "$ROOT" && DSH_HOME="$home" dsh plugin --profile "$PROFILE" add "link:$APP/agent/dsh" >/dev/null 2>&1 ) || true
  fi
  # 模型凭据：软链到用户自己的 DSH 凭据，不复制密钥
  [ -e "$home/.credentials.yaml" ] || ln -sf "$HOME/.dsh/.credentials.yaml" "$home/.credentials.yaml" 2>/dev/null || true

  # 工作区：账号级覆盖优先，否则用共用配置；空值等于「未配置」（工作台会明说）
  local workspace_var="RMB_WORKSPACE_DIR_$account"
  local workspace="${!workspace_var:-$WORKSPACE_DIR}"
  # 记下本次启动解析到的工作区：status 往往在另一个 shell 里跑，不能指望它带着同样的 env
  mkdir -p "$STATE/workdirs"
  printf '%s' "$workspace" > "$STATE/workdirs/$account"

  info "${account}：启动工作台（端口 ${port}）"
  (
    cd "$ROOT"
    DSH_HOME="$home" \
    DSH_PERMISSION_MODE=read-only \
    RMB_WORKSPACE_DIR="$workspace" \
    RMB_AGENT_BASE="$API_BASE" \
    RMB_AGENT_TOKEN="$token" \
    RMB_AGENT_ACCOUNT="$account" \
    RMB_AGENT_NAME="$name" \
    RMB_WEB_BASE="$WEB_BASE" \
    ALL_PROXY=http://127.0.0.1:7890 all_proxy=http://127.0.0.1:7890 \
    HTTPS_PROXY=http://127.0.0.1:7890 https_proxy=http://127.0.0.1:7890 \
    nohup dsh --profile "$PROFILE" --port "$port" --no-open >> "$log" 2>&1 &
  )
  # 从日志里抓最新入口地址，并**当场验证**：重启会换 token，记错一条就是个打不开的链接
  local url=""
  for _ in $(seq 1 40); do
    url="$(grep -oE "http://127\.0\.0\.1:$port/\?token=[A-Za-z0-9_-]+" "$log" 2>/dev/null | tail -1)"
    if [ -n "$url" ]; then
      local code
      code="$(http_code "$url")"
      case "$code" in
        2*|3*) break ;;
        *) url="" ;;
      esac
    fi
    sleep 1
  done
  if [ -n "$url" ]; then
    grep -v "^${account}	" "$STATE/urls.txt" 2>/dev/null > "$STATE/urls.tmp" || true
    printf '%s\t%s\t%s\n' "$account" "$port" "$url" >> "$STATE/urls.tmp"
    mv "$STATE/urls.tmp" "$STATE/urls.txt"
    info "  → $url"
    return 0
  fi
  warn "${account}：起来了但没抓到入口地址，见 $log"
  return 1
}

start_all() {
  start_db || true
  start_channels || true
  # 不整体清空 urls.txt：只按账号覆盖（没重建的实例地址仍然有效）
  for spec in "${INSTANCES[@]}"; do start_instance "$spec" || true; done
}

# ---------- 命令 ----------
cmd_status() {
  local ok=0
  printf '%-14s %-6s %s\n' 部件 端口 状态
  for pair in "共享库:$DB_PORT" "页面通道:$WEB_PORT" "助手通道:$AGENT_PORT"; do
    local name="${pair%%:*}" port="${pair##*:}"
    if listening "$port"; then printf '%-14s %-6s ✅ 在听\n' "$name" "$port"
    else printf '%-14s %-6s ❌ 没起\n' "$name" "$port"; ok=1; fi
  done
  for spec in "${INSTANCES[@]}"; do
    local account="${spec%%:*}"; local rest="${spec#*:}"; local port="${rest%%:*}"
    if listening "$port"; then printf '%-14s %-6s ✅ 在听\n' "$account 工作台" "$port"
    else printf '%-14s %-6s ❌ 没起\n' "$account 工作台" "$port"; ok=1; fi
  done
  echo
  echo "工作区（启动配置）："
  for spec in "${INSTANCES[@]}"; do
    local account="${spec%%:*}"
    local account_var="RMB_WORKSPACE_DIR_$account"
    local dir="${!account_var:-$WORKSPACE_DIR}"
    if [ -z "$dir" ] && [ -f "$STATE/workdirs/$account" ]; then dir="$(cat "$STATE/workdirs/$account")"; fi
    if [ -n "$dir" ]; then printf '  %-6s %s\n' "$account" "$dir"
    else printf '  %-6s 未配置（不新建会话；设置 RMB_WORKSPACE_DIR）\n' "$account"; fi
  done
  echo
  echo "入口地址（已逐个验证）："
  local any=0
  for spec in "${INSTANCES[@]}"; do
    local account="${spec%%:*}" rest port log url code
    rest="${spec#*:}"; port="${rest%%:*}"
    log="$STATE/dsh-$account.log"
    url="$(grep -oE "http://127\.0\.0\.1:$port/\?token=[A-Za-z0-9_-]+" "$log" 2>/dev/null | tail -1)"
    [ -n "$url" ] || url="$(awk -F'\t' -v a="$account" '$1==a {print $3}' "$STATE/urls.txt" 2>/dev/null | tail -1)"
    if [ -z "$url" ]; then
      printf '  %-6s （还没启动过）\n' "$account"
      continue
    fi
    code="$(http_code "$url")"
    case "$code" in
      2*|3*) printf '  %-6s %s\n' "$account" "$url"; any=1 ;;
      *) printf '  %-6s ⚠️  地址已过期（%s）；跑一次 start 重开\n' "$account" "$code" ;;
    esac
  done
  [ "$any" = "1" ] || true
  echo
  echo "业务通道健康：页面 $(http_code "$WEB_BASE/")、助手 $(http_code "$API_BASE/api/agent/work")（401 = 在，但需要令牌）"
  return "$ok"
}

cmd_watch() {
  local interval="${1:-15}"
  info "巡检中（每 ${interval}s 一次；Ctrl-C 退出）"
  while true; do
    local healed=0
    start_db || true
    if ! listening "$WEB_PORT" || ! listening "$AGENT_PORT"; then
      warn "$(date +%H:%M:%S) 业务通道掉了，补起"
      start_channels || true
      healed=1
    fi
    for spec in "${INSTANCES[@]}"; do
      local account="${spec%%:*}" rest port
      rest="${spec#*:}"; port="${rest%%:*}"
      if ! listening "$port"; then
        warn "$(date +%H:%M:%S) $account 工作台掉了，补起"
        start_instance "$spec" || true
        healed=1
      fi
    done
    [ "$healed" = "1" ] || printf '.'
    sleep "$interval"
  done
}

cmd_stop() {
  for spec in "${INSTANCES[@]}"; do
    local rest port
    rest="${spec#*:}"; port="${rest%%:*}"
    if [ -n "$(pid_of "$port")" ]; then
      stop_instance "$port" && info "停了端口 ${port}"
    fi
  done
}

# 重签令牌并重启实例。令牌过期或撤销后，这是唯一恢复路径：
# host 启动时把令牌读进环境，页面里没有续期端点。
cmd_reissue() {
  local wanted="${1:-all}"
  case "$wanted" in
    all|E1001|E1002) ;;
    *) echo "用法：$0 reissue [E1001|E1002|all]" >&2; return 2 ;;
  esac
  local failed=0
  for spec in "${INSTANCES[@]}"; do
    local account="${spec%%:*}" rest port password
    rest="${spec#*:}"; port="${rest%%:*}"
    password="${spec#*:*:*:}"
    if [ "$wanted" != "all" ] && [ "$wanted" != "$account" ]; then continue; fi
    info "${account}：停实例（${port}）"
    stop_instance "$port" || true
    rm -f "$STATE/tokens/$account.token"
    if ! token_for "$account" "$password" >/dev/null; then
      warn "${account}：重签失败（页面通道是否在跑？）"
      failed=1
      continue
    fi
    info "${account}：已重签，重启实例"
    start_instance "$spec" || failed=1
  done
  return "$failed"
}

case "${1:-status}" in
  status) cmd_status ;;
  start) start_all ;;
  watch) shift || true; cmd_watch "${1:-15}" ;;
  stop) cmd_stop ;;
  reissue) shift || true; cmd_reissue "${1:-all}" ;;
  *) echo "用法：$0 {status|start|watch [秒]|stop|reissue [账号|all]}" >&2; exit 2 ;;
esac
