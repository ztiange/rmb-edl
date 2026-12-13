#!/usr/bin/env bash
# rmb-edl 发布构建：domain 库 → 前端 → 双通道 fat jar → 运行镜像。
#
# 为什么需要它：
#   生产拓扑（deploy/docker-compose.yml）要两个 fat jar 与镜像；构建链有顺序依赖
#   （domain/build.sh 先 install rmb 库，前端 dist 拷入静态资源，再 mvn package），
#   手工逐步容易漏。本脚本把整条链固化，产物落 deploy/.build/（已 gitignore）。
#
# 用法：
#   scripts/rmb-release.sh build      全链构建（domain + ui + jar + 镜像）
#   scripts/rmb-release.sh jars       只构建两个 fat jar（跳过 domain 与镜像）
#   scripts/rmb-release.sh images     只构建镜像（要求 jar 已就绪）
#   scripts/rmb-release.sh ddl        重新生成 MySQL DDL（起临时库建表后导出，见 deploy/README.md）
#
# 约定：
#   RMB_IMAGE_TAG   镜像标签，默认 latest
#   跳过 domain：SKIP_DOMAIN=1（rmb 库已 install 时）
#   跳过前端：  SKIP_UI=1（静态资源已就绪时）

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
. "$ROOT/scripts/rmb-slot.sh"

BUILD_DIR="$ROOT/deploy/.build"
IMAGE_TAG="${RMB_IMAGE_TAG:-latest}"

info() { printf '%s\n' "$*"; }
die()  { printf '错误: %s\n' "$*" >&2; exit 1; }

build_domain() {
  if [ "${SKIP_DOMAIN:-0}" = "1" ]; then
    info "跳过 domain（SKIP_DOMAIN=1）"
    return 0
  fi
  info "== domain/build.sh（生成 → 测试 → install rmb 库）"
  ( cd "$ROOT/domain" && ./build.sh )
}

build_ui() {
  if [ "${SKIP_UI:-0}" = "1" ]; then
    info "跳过前端（SKIP_UI=1）"
    return 0
  fi
  info "== 前端构建并拷入静态资源"
  ( cd "$ROOT/app/web/ui" && npm run build )
  local static="$ROOT/app/web/server/src/main/resources/static"
  mkdir -p "$static"
  cp -R "$ROOT/app/web/ui/dist/." "$static/"
}

build_jars() {
  info "== Maven 打包双通道（反应堆 core → web/agent）"
  ( cd "$ROOT" && mvn -q -DskipTests package )
  mkdir -p "$BUILD_DIR"
  cp "$ROOT/app/web/server/target/rmb-web.jar" "$BUILD_DIR/rmb-web.jar"
  cp "$ROOT/app/agent/server/target/rmb-agent.jar" "$BUILD_DIR/rmb-agent.jar"
  info "jar 就绪：$BUILD_DIR/rmb-web.jar、rmb-agent.jar"
}

build_images() {
  [ -f "$BUILD_DIR/rmb-web.jar" ] || die "缺少 $BUILD_DIR/rmb-web.jar，先跑 jars"
  [ -f "$BUILD_DIR/rmb-agent.jar" ] || die "缺少 $BUILD_DIR/rmb-agent.jar，先跑 jars"
  command -v docker >/dev/null 2>&1 || die "找不到 docker"
  info "== 构建镜像 rmb-web:$IMAGE_TAG、rmb-agent:$IMAGE_TAG"
  docker build -f "$ROOT/deploy/Dockerfile" --build-arg JAR_FILE=deploy/.build/rmb-web.jar \
    -t "rmb-web:$IMAGE_TAG" "$ROOT"
  docker build -f "$ROOT/deploy/Dockerfile" --build-arg JAR_FILE=deploy/.build/rmb-agent.jar \
    -t "rmb-agent:$IMAGE_TAG" "$ROOT"
}

case "${1:-build}" in
  build)  build_domain; build_ui; build_jars; build_images ;;
  jars)   build_jars ;;
  images) build_images ;;
  ddl)    die "DDL 重生成步骤见 deploy/README.md（需临时 MySQL 库，未固化进脚本以免误连生产库）" ;;
  -h|--help) sed -n '2,20p' "$0" ;;
  *) die "未知命令：$1（build | jars | images | ddl）" ;;
esac

info "完成。下一步：docker compose -f deploy/docker-compose.yml up -d（首次须设 RMB_ADMIN_INITIAL_PASSWORD）"
