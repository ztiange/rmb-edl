#!/usr/bin/env bash
# rmb 开发运行脚本：共享库 + 页面通道 + 助手通道。
#
# 为什么需要它（不是多余封装）：
#   直接 `java -jar app/web/server/target/rmb-web.jar` 时，进程读的就是 target 里那个 fat jar。
#   此后任何一次 `mvn package` 都会原地重写同一个文件，而 Spring Boot 的嵌套 jar 是懒加载：
#   已加载的类（Spring、Hibernate、Controller）照常工作，第一次才用到的类则 ClassNotFoundException。
#   这类失败常常正好发生在「打异常日志」的路径上，于是把 Tomcat 的 socket 线程打死，
#   响应一个字节都写不出去 —— 表现为「端口在听、TCP 连得上、请求永远没响应」。
#   本脚本每次启动先把 jar 复制到 $RUN_DIR/jars 再从副本运行，target 里怎么重建都不影响在跑的进程；
#   同时记录构建产物的 sha256，`status` 会提示「构建产物已变，需 restart 才能生效」。
#
# 用法：
#   scripts/rmb-dev.sh start          起 PostgreSQL 容器（如需）+ 页面通道 + 助手通道
#   scripts/rmb-dev.sh stop           停两个通道（保留 PostgreSQL 容器）
#   scripts/rmb-dev.sh stop --all     连 PostgreSQL 容器一起停
#   scripts/rmb-dev.sh restart        两个通道换用最新的构建产物重启
#   scripts/rmb-dev.sh status         进程 / 端口 / jar 是否已过期
#   scripts/rmb-dev.sh logs web       跟踪日志（web | agent | db）
#   scripts/rmb-dev.sh db-start       只起 PostgreSQL
#   scripts/rmb-dev.sh db-stop        只停 PostgreSQL
#   scripts/rmb-dev.sh db-reset       重建 rmb_edl 数据库（先停通道）
#
# 约定与可覆盖项：
#   RMB_RUN_DIR   运行目录（jar 副本、日志、pid），默认 /tmp/rmb-run
#   RMB_PG_CONTAINER  PostgreSQL 容器，默认 rmb-postgres
#   RMB_PG_IMAGE      容器镜像，默认 postgres:16-alpine
#   RMB_DB_PORT       PostgreSQL 端口，默认 5433
#   RMB_DB_NAME       数据库名，默认 rmb_edl（与其它项目的 rmb 库隔离）
#   RMB_DB_USER       PostgreSQL 用户，默认 postgres
#   RMB_DB_PASSWORD   PostgreSQL 密码，默认 postgres

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[ -f "$ROOT/scripts/rmb-slot.sh" ] || { printf '错误: 缺少 scripts/rmb-slot.sh\n' >&2; exit 1; }
# 并行 worktree 隔离：按槽位给 RMB_RUN_DIR 与 Maven 本地仓库默认值（见 scripts/rmb-slot.sh）
. "$ROOT/scripts/rmb-slot.sh"
APP="$ROOT/app"
RUN_DIR="${RMB_RUN_DIR:-/tmp/rmb-run}"
STAGE="$RUN_DIR/jars"

DB_CONTAINER="${RMB_PG_CONTAINER:-rmb-postgres}"
DB_IMAGE="${RMB_PG_IMAGE:-postgres:16-alpine}"
DB_PORT="${RMB_DB_PORT:-5433}"
DB_NAME="${RMB_DB_NAME:-rmb_edl}"
DB_USER="${RMB_DB_USER:-postgres}"
DB_PASSWORD="${RMB_DB_PASSWORD:-postgres}"
DB_URL="jdbc:postgresql://127.0.0.1:$DB_PORT/$DB_NAME"
DB_DRIVER=org.postgresql.Driver

WEB_JAR="$APP/web/server/target/rmb-web.jar"
AGENT_JAR="$APP/agent/server/target/rmb-agent.jar"

WEB_PORT="${RMB_WEB_PORT:-8081}"
AGENT_PORT="${RMB_AGENT_PORT:-8082}"

info() { printf '%s\n' "$*"; }
warn() { printf '警告: %s\n' "$*" >&2; }
die()  { printf '错误: %s\n' "$*" >&2; exit 1; }

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'
  else shasum -a 256 "$1" | awk '{print $1}'; fi
}

port_listening() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

pid_on_port() {
  lsof -nP -tiTCP:"$1" -sTCP:LISTEN 2>/dev/null | head -1 || true
}

alive() { [ -n "${1:-}" ] && kill -0 "$1" 2>/dev/null; }

http_code() {
  curl -s -o /dev/null --noproxy '*' --max-time 2 -w '%{http_code}' "$1" 2>/dev/null || true
}

wait_port() {
  local port=$1 timeout=${2:-30} i
  for i in $(seq 1 "$timeout"); do
    port_listening "$port" && return 0
    sleep 1
  done
  return 1
}

wait_http_200() {
  local url=$1 timeout=${2:-60} i
  for i in $(seq 1 "$timeout"); do
    [ "$(http_code "$url")" = "200" ] && return 0
    sleep 1
  done
  return 1
}

# --- PostgreSQL 容器 -------------------------------------------------------
# 默认复用已有的 rmb-postgres:5433；容器不存在时按默认镜像创建。
docker_ok() { command -v docker >/dev/null 2>&1; }

db_container_state() {
  docker inspect -f '{{.State.Running}}' "$DB_CONTAINER" 2>/dev/null || true
}

db_server_ready() {
  docker exec "$DB_CONTAINER" pg_isready -U "$DB_USER" -d postgres >/dev/null 2>&1
}

ensure_database() {
  local safe exists
  safe=${DB_NAME//\'/\'\'}
  exists=$(docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d postgres -tAc \
    "SELECT 1 FROM pg_database WHERE datname='$safe'" 2>/dev/null | tr -d '[:space:]' || true)
  if [ "$exists" != "1" ]; then
    info "共享库：创建数据库 $DB_NAME"
    docker exec "$DB_CONTAINER" createdb -U "$DB_USER" "$DB_NAME" \
      || die "createdb $DB_NAME 失败"
  fi
}

start_db() {
  docker_ok || die "找不到 docker（PostgreSQL 运行在 $DB_CONTAINER 容器）"
  local running
  running=$(db_container_state)
  if [ -z "$running" ]; then
    info "共享库：创建并启动容器 ${DB_CONTAINER}（${DB_IMAGE}）"
    docker run -d --name "$DB_CONTAINER" \
      -e POSTGRES_USER="$DB_USER" -e POSTGRES_PASSWORD="$DB_PASSWORD" -e POSTGRES_DB="$DB_NAME" \
      -p "$DB_PORT:5432" "$DB_IMAGE" >/dev/null \
      || die "创建容器 $DB_CONTAINER 失败"
  elif [ "$running" != "true" ]; then
    info "共享库：启动容器 $DB_CONTAINER"
    docker start "$DB_CONTAINER" >/dev/null || die "启动容器 $DB_CONTAINER 失败"
  else
    info "共享库：容器 $DB_CONTAINER 已在运行"
  fi
  local i
  for i in $(seq 1 30); do db_server_ready && break; sleep 1; done
  db_server_ready || die "PostgreSQL 未就绪（docker logs ${DB_CONTAINER}）"
  ensure_database
}

stop_db() {
  docker_ok || return 0
  if [ "$(db_container_state)" = "true" ]; then
    info "共享库：停止容器 $DB_CONTAINER"
    docker stop "$DB_CONTAINER" >/dev/null || warn "停止容器 $DB_CONTAINER 失败"
  else
    info "共享库：容器 $DB_CONTAINER 未运行，跳过"
  fi
}

# --- 进程接管 -------------------------------------------------------------
# 端口上已经有进程（例如手工启动的）时，把它记进 pid 文件，让 status/stop 能管到它。
# 进程必须属于本 checkout（命令行里出现本运行目录的 jar 副本路径），否则并行 worktree
# 会把别人的通道当成自己的接管下来。
adopt() {
  local name=$1 port=$2 pidfile="$RUN_DIR/$1.pid" pid
  alive "$(cat "$pidfile" 2>/dev/null || true)" && return 0
  pid=$(pid_on_port "$port")
  [ -n "$pid" ] || return 1
  rmb_pid_belongs "$pid" "$STAGE" \
    || die "$name 端口 $port 被其它 checkout 的进程占用（PID $pid）；请先在那个 checkout 停止它"
  echo "$pid" > "$pidfile"
  warn "$name 端口 $port 已被 PID $pid 占用（非本脚本启动），已接管"
  return 0
}


# 把构建产物复制成一份「运行中不受重建影响」的副本。
stage_jar() {
  local name=$1 src=$2 dst="$STAGE/$1.jar" sha
  [ -f "$src" ] || die "缺少构建产物 $src —— 请先在仓库根执行 mvn package（域库先用 domain/build.sh 安装）"
  mkdir -p "$STAGE"
  sha=$(sha256_file "$src")
  if [ -f "$dst" ] && [ "$(cat "$STAGE/$name.sha" 2>/dev/null || true)" = "$sha" ]; then
    info "${name}：构建产物未变，复用运行副本"
    return 0
  fi
  cp -f "$src" "$dst.tmp" && mv -f "$dst.tmp" "$dst"
  printf '%s' "$sha" > "$STAGE/$name.sha"
  info "${name}：已复制构建产物到运行目录（sha256 ${sha:0:12}）"
}

jar_has_postgres_driver() {
  local jar=$1
  jar tf "$jar" | grep '^BOOT-INF/lib/postgresql-.*\.jar$' >/dev/null
}

start_channel() {
  local name=$1 port=$2 jar="$STAGE/$1.jar" pidfile="$RUN_DIR/$1.pid" pid
  if adopt "$name" "$port"; then
    info "${name}：已在运行（PID $(cat "$pidfile")），跳过"
    return 0
  fi
  # 相对路径（logs/、data/）都按 app/ 解析，必须在这里起
  cd "$APP"
  # 正常构建会把 PostgreSQL 驱动打进 fat jar，此时必须直接 -jar。
  # 若再从外部 classpath 外挂旧驱动，它会覆盖 BOOT-INF/lib 内的正式版本。
  # 只有旧 jar 本身缺失驱动时，才回退到 app/tools/ 或 ~/.m2 外挂。
  local driver="${RMB_PG_DRIVER_JAR:-}"
  if jar_has_postgres_driver "$jar"; then
    driver=""
  elif [ -z "$driver" ]; then
    local candidate
    for candidate in "$APP"/tools/postgresql-*.jar; do
      [ -f "$candidate" ] && { driver="$candidate"; break; }
    done
    [ -n "$driver" ] || driver=$(ls "$HOME"/.m2/repository/org/postgresql/postgresql/*/postgresql-*.jar 2>/dev/null | sort -V | tail -1 || true)
  fi
  if [ -n "$driver" ] && [ -f "$driver" ]; then
    nohup java -Dhibernate.auto_quote_keyword=true -cp "$jar:$driver" \
      org.springframework.boot.loader.launch.JarLauncher \
      --server.port="$port" \
      --db.driver="$DB_DRIVER" --db.url="$DB_URL" --db.user="$DB_USER" --db.password="$DB_PASSWORD" \
      --db.ddl=update >> "$RUN_DIR/$name.log" 2>&1 &
  else
    nohup java -Dhibernate.auto_quote_keyword=true -jar "$jar" \
      --server.port="$port" \
      --db.driver="$DB_DRIVER" --db.url="$DB_URL" --db.user="$DB_USER" --db.password="$DB_PASSWORD" \
      --db.ddl=update >> "$RUN_DIR/$name.log" 2>&1 &
  fi
  pid=$!
  echo "$pid" > "$pidfile"
  info "${name}：启动中（PID ${pid}，端口 ${port}）"
}

cmd_start() {
  mkdir -p "$RUN_DIR"
  # 助手通道的落锤确认（D7）由 rmb-agent-dev.sh 记录在 $RUN_DIR/agent.confirm。
  # 直接用本脚本 start / restart 时按记录恢复：否则一次普通重启会静默把 dev-direct-confirm
  # 关回 false，助手侧的提交、批准、声明、匹配全部变成 403 CONFIRM_CHANNEL_REQUIRED。
  # 显式传入的 RMB_AGENT_DEV_CONFIRM 优先，本脚本不改变默认值（仓库默认仍是 false）。
  if [ -z "${RMB_AGENT_DEV_CONFIRM:-}" ] && [ -f "$RUN_DIR/agent.confirm" ]; then
    RMB_AGENT_DEV_CONFIRM="$(cat "$RUN_DIR/agent.confirm")"
    export RMB_AGENT_DEV_CONFIRM
  fi
  # 同理恢复会话内确认（A 档）：记录为 true 时按「先亮摘要、员工认可后再落锤」启动。
  if [ -z "${RMB_AGENT_CONFIRM_IN_CHAT:-}" ] && [ -f "$RUN_DIR/agent.confirm-in-chat" ]; then
    RMB_AGENT_CONFIRM_IN_CHAT="$(cat "$RUN_DIR/agent.confirm-in-chat")"
    export RMB_AGENT_CONFIRM_IN_CHAT
  fi
  start_db
  stage_jar web "$WEB_JAR"
  stage_jar agent "$AGENT_JAR"

  start_channel web "$WEB_PORT"
  wait_http_200 "http://127.0.0.1:$WEB_PORT/login" 90 \
    || { tail -15 "$RUN_DIR/web.log" >&2; die "页面通道未就绪，见 $RUN_DIR/web.log"; }

  start_channel agent "$AGENT_PORT"
  local code=""
  for _ in $(seq 1 60); do
    code=$(http_code "http://127.0.0.1:$AGENT_PORT/")
    [ -n "$code" ] && [ "$code" != "000" ] && break
    sleep 1
  done
  [ -n "$code" ] && [ "$code" != "000" ] \
    || { tail -15 "$RUN_DIR/agent.log" >&2; die "助手通道未就绪，见 $RUN_DIR/agent.log"; }

  info ""
  info "页面通道  http://127.0.0.1:$WEB_PORT/   （日志 $RUN_DIR/web.log）"
  info "助手通道  http://127.0.0.1:$AGENT_PORT/  （日志 $RUN_DIR/agent.log）"
  info "共享库    PostgreSQL $DB_CONTAINER 127.0.0.1:$DB_PORT/$DB_NAME"
  cmd_status
}

# --- PostgreSQL 单独命令（供 reset 使用） ---------------------------------
cmd_db_start() { start_db; }
cmd_db_stop() { stop_db; }

cmd_db_reset() {
  docker_ok || die "找不到 docker（PostgreSQL 运行在 $DB_CONTAINER 容器）"
  start_db
  info "共享库：重建数据库 $DB_NAME"
  docker exec "$DB_CONTAINER" dropdb -U "$DB_USER" --if-exists --force "$DB_NAME" \
    || die "dropdb $DB_NAME 失败（先停两个通道）"
  docker exec "$DB_CONTAINER" createdb -U "$DB_USER" "$DB_NAME" \
    || die "createdb $DB_NAME 失败"
  info "数据库 $DB_NAME 已重建；下次启动通道会自动建表并播种"
}

# --- 停止 -----------------------------------------------------------------
stop_one() {
  local name=$1 port=$2 pidfile="$RUN_DIR/$1.pid" pid i
  pid=$(cat "$pidfile" 2>/dev/null || true)
  alive "$pid" || pid=$(pid_on_port "$port")   # pid 文件丢了也能按端口兜底
  if ! alive "$pid"; then
    rm -f "$pidfile"
    return 0
  fi
  # 端口兜底可能落到别的 checkout 的进程上：不属于本 checkout 就不动它。
  if ! rmb_pid_belongs "$pid" "$STAGE"; then
    warn "${name}：端口 $port 上的 PID $pid 不属于本 checkout，不停止"
    return 0
  fi
  info "${name}：停止（PID ${pid}）"
  kill -TERM "$pid" 2>/dev/null || true
  for i in $(seq 1 20); do
    alive "$pid" || break
    sleep 1
  done
  if alive "$pid"; then
    warn "${name}：$pid 不响应 TERM，强制结束"
    kill -KILL "$pid" 2>/dev/null || true
  fi
  rm -f "$pidfile"
}

cmd_stop() {
  stop_one web "$WEB_PORT"
  stop_one agent "$AGENT_PORT"
  if [ "${1:-}" = "--all" ] || [ "${1:-}" = "all" ]; then
    stop_db
  fi
  info "已停止"
}

# --- 状态 -----------------------------------------------------------------
cmd_status() {
  local pid pidfile src staged stale=0

  printf '%-8s %-6s %-8s %-10s %s\n' 通道 PID 端口 状态 构建产物
  for pair in "web:$WEB_PORT:$WEB_JAR" "agent:$AGENT_PORT:$AGENT_JAR"; do
    name=${pair%%:*}; rest=${pair#*:}; port=${rest%%:*}; src=${rest#*:}
    pidfile="$RUN_DIR/$name.pid"
    pid=$(cat "$pidfile" 2>/dev/null || pid_on_port "$port")
    if alive "$pid" && ! rmb_pid_belongs "$pid" "$STAGE"; then
      printf '%-8s %-6s %-8s %-10s %s\n' "$name" "$pid" "$port" "外部进程" "属于其它 checkout"
      continue
    fi
    if alive "$pid"; then
      staged="$STAGE/$name.sha"
      if [ ! -f "$src" ]; then
        note="构建产物缺失"; stale=1
      elif [ -f "$staged" ] && [ "$(sha256_file "$src")" != "$(cat "$staged")" ]; then
        note="已更新 → 需 restart 生效"; stale=1
      else
        note="与运行副本一致"
      fi
      printf '%-8s %-6s %-8s %-10s %s\n' "$name" "$pid" "$port" "运行中" "$note"
    else
      printf '%-8s %-6s %-8s %-10s %s\n' "$name" "-" "$port" "未运行" "-"
    fi
  done

  local running; running=$(db_container_state)
  if [ "$running" = "true" ]; then
    printf '%-8s %-6s %-8s %-10s %s\n' 共享库 "$(pid_on_port "$DB_PORT")" "$DB_PORT" "运行中" "$DB_CONTAINER ($DB_NAME)"
  else
    printf '%-8s %-6s %-8s %-10s %s\n' 共享库 "-" "$DB_PORT" "未运行" "$DB_CONTAINER ($DB_NAME)"
  fi
  return $stale
}

cmd_logs() {
  local name=${1:-web} file
  case "$name" in
    web|agent)
      file="$RUN_DIR/$name.log"
      [ -f "$file" ] || die "日志不存在：$file"
      tail -f "$file"
      ;;
    db|postgres)
      docker_ok || die "找不到 docker"
      docker logs -f "$DB_CONTAINER"
      ;;
    *) die "未知日志：${name}（可选 web / agent / db）" ;;
  esac
}

usage() { sed -n '2,34p' "$0" | sed 's/^# \{0,1\}//'; }

main() {
  local cmd=${1:-help}; shift || true
  case "$cmd" in
    start)   cmd_start "$@" ;;
    stop)    cmd_stop "$@" ;;
    restart) cmd_stop "$@"; cmd_start ;;
    db-start) cmd_db_start ;;
    db-stop) cmd_db_stop ;;
    db-reset) cmd_db_reset ;;
    status)  cmd_status "$@" ;;
    logs)    cmd_logs "$@" ;;
    help|-h|--help) usage ;;
    *) usage; die "未知命令：$cmd" ;;
  esac
}

main "$@"
