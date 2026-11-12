#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$PROJECT_DIR/.." && pwd)"

MVN="${MVN:-mvn}"
MVN_OPTS="${MVN_OPTS:-}"

# 编译器 jar 查找顺序：显式 COMPILER → 工程内置 tools/edl-compiler.jar（便于锁定版本）
# → 上层仓库的本地构建 → 已安装的 EDL VS Code 扩展（扩展包里内置了编译器）
# 这样本工程放在仓库里、单独拷出去、或者在没有编译器的机器上都还能构建。
find_compiler() {
  if [[ -n "${COMPILER:-}" ]]; then
    echo "$COMPILER"
    return
  fi
  local candidate
  for candidate in \
    "$PROJECT_DIR/tools/edl-compiler.jar" \
    "$REPO_DIR/lang-edl/cli/target/edl-compiler.jar"; do
    if [[ -f "$candidate" ]]; then
      echo "$candidate"
      return
    fi
  done
  # 装了多个版本的扩展时取版本号最大的那个
  candidate="$(ls -1 "$HOME"/.vscode/extensions/langlab.edl-vscode-*/resources/edl-compiler.jar 2>/dev/null \
    | sort -V | tail -1 || true)"
  echo "$candidate"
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
  echo "找不到 EDL 编译器（试过 tools/edl-compiler.jar、上层仓库构建和已安装的 EDL 扩展）。" >&2
  echo "请先在仓库根目录运行 ./build.sh，或安装 EDL VS Code 扩展，或用 COMPILER=/path/to/edl-compiler.jar 指定。" >&2
  exit 1
}
echo "==> 使用编译器：$COMPILER"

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
  --ignore-classpath-models \
  --base-dir "$PROJECT_DIR" \
  --output-dir "$GEN_DIR" \
  --classpath "$PROJECT_DIR/target/classes:$(cat "$PROJECT_DIR/target/gen-cp.txt")" \
  "$PROJECT_DIR/src/model"

echo "==> 编译生成的 Java 源码"
mvn_project compile

TEST_GEN_DIR="$PROJECT_DIR/target/test-edl-gen"
echo "==> 收集测试依赖"
mvn_project dependency:build-classpath \
  -Dmdep.outputFile="$PROJECT_DIR/target/test-gen-cp.txt" \
  -Dmdep.includeScope=test

echo "==> 生成 EDL 测试源码"
rm -rf "$TEST_GEN_DIR"
mkdir -p "$TEST_GEN_DIR"
"$JAVA_HOME/bin/java" -jar "$COMPILER" \
  --ignore-classpath-models \
  --base-dir "$PROJECT_DIR" \
  --output-dir "$TEST_GEN_DIR" \
  --classpath "$PROJECT_DIR/target/classes:$(cat "$PROJECT_DIR/target/test-gen-cp.txt")" \
  "$PROJECT_DIR/src/test/model"

echo "==> 重新编译主源码并运行 EDL 测试"
rm -rf "$PROJECT_DIR/target/classes"
mvn_project test
