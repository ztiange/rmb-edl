#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$PROJECT_DIR/.." && pwd)"

# 并行 worktree 隔离：mvn install 只写本 checkout 的 head 仓库，第三方依赖仍读共享 ~/.m2
# （见 scripts/rmb-slot.sh）。根级 mvn 也要先 source 它，否则 app 会解析到别的 checkout 的 rmb jar。
if [[ -f "$REPO_DIR/scripts/rmb-slot.sh" ]]; then
  # shellcheck disable=SC1091
  . "$REPO_DIR/scripts/rmb-slot.sh"
fi

MVN="${MVN:-mvn}"
MVN_OPTS="${MVN_OPTS:-}"

# 编译器只认两处：显式 COMPILER，或 edl-compiler.version 钉住的正式版坐标
# （~/.m2 里 edu/fudan/lang/edl/edl-compiler/<version>/）。不再回退到 tools/、上层仓库构建产物
# 或 VS Code 扩展——那些是别的 checkout 的在途产物，语法可能与本工程模型不匹配，
# 会报成一堆看似模型错误的解析失败。缺失或 sha256 不符直接失败。
COMPILER_PIN="$PROJECT_DIR/edl-compiler.version"
M2_REPO="${M2_REPO:-$HOME/.m2/repository}"

pin_value() {
  [[ -f "$COMPILER_PIN" ]] || return 1
  awk -F= -v k="$1" '$1 == k { print $2 }' "$COMPILER_PIN" | tail -1
}

sha256_of() {
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | cut -d' ' -f1
  else
    sha256sum "$1" | cut -d' ' -f1
  fi
}

find_compiler() {
  if [[ -n "${COMPILER:-}" ]]; then
    echo "$COMPILER"
    return
  fi
  local version sha jar actual
  version="$(pin_value version || true)"
  [[ -n "$version" ]] || {
    echo "缺少编译器版本锚点：$COMPILER_PIN 里没有 version=…" >&2
    exit 1
  }
  jar="$M2_REPO/edu/fudan/lang/edl/edl-compiler/$version/edl-compiler-$version.jar"
  [[ -f "$jar" ]] || {
    echo "找不到 EDL 编译器 $version：$jar" >&2
    echo "安装：cd ~/Projects/lang-edl-v5 && ./release.sh --compiler $version --ref <该版本发布的 commit>" >&2
    echo "或临时指定：COMPILER=/path/to/edl-compiler.jar ./build.sh" >&2
    exit 1
  }
  sha="$(pin_value sha256 || true)"
  if [[ -n "$sha" ]]; then
    actual="$(sha256_of "$jar")"
    [[ "$actual" == "$sha" ]] || {
      echo "EDL 编译器 $version 与锚点不符：$jar" >&2
      echo "  锚点 sha256 $sha" >&2
      echo "  实际 sha256 $actual" >&2
      exit 1
    }
  fi
  echo "$jar"
}
COMPILER="$(find_compiler)"

if [[ -z "${JAVA_HOME:-}" ]]; then
  if [[ -d "$HOME/.sdkman/candidates/java/21.0.6-tem" ]]; then
    export JAVA_HOME="$HOME/.sdkman/candidates/java/21.0.6-tem"
  else
    echo "请把 JAVA_HOME 指向 JDK 21" >&2
    exit 1
  fi
fi

[[ -f "$COMPILER" ]] || {
  echo "找不到 EDL 编译器：$COMPILER" >&2
  exit 1
}
echo "==> 使用编译器：$COMPILER"

# 运行时概念（UserActor / Party / TSKTask 等）的模型与实现都由依赖 jar 提供：
# edl.common 与 edldomain 把各自的 src/main/model 下的 .edl 打进 jar，编译器直接索引
# classpath 中的模型即可解析父类型。不再把运行时模型目录当 source 传入——那样会把
# 290 个运行时类重复生成进本工程产物，与 maven 依赖形成两份同名实现。

mvn_project() {
  ( cd "$PROJECT_DIR" && "$MVN" $MVN_OPTS "$@" )
}

echo "==> 收集 RMB 工程依赖"
mvn_project clean dependency:build-classpath \
  -Dmdep.outputFile="$PROJECT_DIR/target/gen-cp.txt" \
  -Dmdep.includeScope=compile

echo "==> 编译手写 Java 源码（EDL 生成的 classpath 需要）"
mvn_project compile

GEN_DIR="$PROJECT_DIR/target/edl-gen"
mkdir -p "$GEN_DIR"
echo "==> 生成 EDL Java 源码"
"$JAVA_HOME/bin/java" -jar "$COMPILER" \
  --base-dir "$PROJECT_DIR" \
  --output-dir "$GEN_DIR" \
  --classpath "$PROJECT_DIR/target/classes:$(cat "$PROJECT_DIR/target/gen-cp.txt")" \
  "$PROJECT_DIR/src/model"

# 生成目录只应含本工程模型（rmb/）；出现 edu/ 说明运行时模型又被当 source 重复生成
if [[ -d "$GEN_DIR/edu" ]]; then
  echo "生成目录出现 edu/：运行时模型被重复生成，其实现应只由 edl.common / edldomain jar 提供。" >&2
  exit 1
fi

echo "==> 编译生成的 Java 源码"
mvn_project compile

TEST_GEN_DIR="$PROJECT_DIR/target/test-edl-gen"
echo "==> 收集测试依赖"
mvn_project dependency:build-classpath \
  -Dmdep.outputFile="$PROJECT_DIR/target/test-gen-cp.txt" \
  -Dmdep.includeScope=test

echo "==> 生成 EDL 模型单元测试与验收测试源码"
rm -rf "$TEST_GEN_DIR"
mkdir -p "$TEST_GEN_DIR"
"$JAVA_HOME/bin/java" -jar "$COMPILER" \
  --base-dir "$PROJECT_DIR" \
  --output-dir "$TEST_GEN_DIR" \
  --classpath "$PROJECT_DIR/target/classes:$(cat "$PROJECT_DIR/target/test-gen-cp.txt")" \
  "$PROJECT_DIR/src/test/model" \
  "$PROJECT_DIR/src/test/acceptance"

STALE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/rmb-edl-stale.XXXXXX")"
cleanup_stale() {
  find "$STALE_DIR" -depth -delete 2>/dev/null || true
}
trap cleanup_stale EXIT

echo "==> 强制重新编译主源码"
# 生成源码后移除旧输出与增量状态，确保测试运行时 target/classes 完整且稳定。
mkdir -p "$STALE_DIR/maven-status"
if [[ -d "$PROJECT_DIR/target/classes" ]]; then
  mv "$PROJECT_DIR/target/classes" "$STALE_DIR/classes"
fi
if [[ -d "$PROJECT_DIR/target/maven-status/maven-compiler-plugin/compile" ]]; then
  mv "$PROJECT_DIR/target/maven-status/maven-compiler-plugin/compile" "$STALE_DIR/maven-status/compile"
fi
mvn_project compile -Dmaven.compiler.useIncrementalCompilation=false

echo "==> 强制重新编译测试源码"
if [[ -d "$PROJECT_DIR/target/test-classes" ]]; then
  mv "$PROJECT_DIR/target/test-classes" "$STALE_DIR/test-classes"
fi
if [[ -d "$PROJECT_DIR/target/maven-status/maven-compiler-plugin/testCompile" ]]; then
  mv "$PROJECT_DIR/target/maven-status/maven-compiler-plugin/testCompile" "$STALE_DIR/maven-status/testCompile"
fi
mvn_project test-compile -Dmaven.compiler.useIncrementalCompilation=false

echo "==> 运行 EDL 测试"
mvn_project surefire:test

echo "==> 发布 rmb jar 到本地仓库（供 app/ 依赖，见根级 design/application-architecture.md §7.1）"
mvn_project install -DskipTests

echo "==> 校验 rmb jar 不含重复的运行时类"
RMB_JAR="$(ls "$PROJECT_DIR"/target/rmb-*.jar | head -1)"
if unzip -l "$RMB_JAR" | grep -q "edu/fudan/langlab/"; then
  echo "$RMB_JAR 含 edu/fudan/langlab 类：运行时实现应只由 edl.common / edldomain jar 提供。" >&2
  exit 1
fi
echo "rmb jar 只含本工程类（$(unzip -l "$RMB_JAR" | grep -c '\.class$') 个 class）"
