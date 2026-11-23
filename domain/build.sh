#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$PROJECT_DIR/.." && pwd)"

MVN="${MVN:-mvn}"
MVN_OPTS="${MVN_OPTS:-}"

# 编译器 jar 查找顺序：显式 COMPILER → 工程内置 tools/edl-compiler.jar（便于锁定版本）
# → 上层仓库的本地构建 → 与本地运行时模型同源的编译器 → 已安装的 EDL VS Code 扩展
# 这样本工程放在仓库里、单独拷出去、或者在没有编译器的机器上都还能构建。
# 注意：扩展内置编译器可能与本地 edl-runtime 版本不匹配（如缺少 IUpgrader.getSteps），
# 优先使用与 RUNTIME_MODEL_DIRS 同源的那份。
# 本工程当前仍需旧文法编译器（command/event/emit 与契约命令破坏性变更之前）：
# 本机可在 tools/ 放置与运行时模型同源的 edl-compiler.jar 与 edl-runtime 副本
# （同源 lang-edl-v5 d92cf0f，该目录不入库）；缺失时回退下面的默认查找顺序。
# 上层 ~/Projects/lang-edl-v5 已演进到新文法，须待 EDL 模型完成 signal→event 迁移后再作为默认工具链。
find_compiler() {
  if [[ -n "${COMPILER:-}" ]]; then
    echo "$COMPILER"
    return
  fi
  local candidate
  for candidate in \
    "$PROJECT_DIR/tools/edl-compiler.jar" \
    "$REPO_DIR/lang-edl/cli/target/edl-compiler.jar" \
    "$HOME/Projects/lang-edl-v5/lang-edl/cli/target/edl-compiler.jar"; do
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

# 模型中继承运行时概念的实体（如 ProcessActor extends UserActor）需要编译器在 source 中
# 看到运行时 EDL 模型；--ignore-classpath-models 仍用于排除 jar 内嵌的旧模型。
RUNTIME_MODEL_DIRS=()
find_runtime_models() {
  local root
  for root in \
    "${EDL_RUNTIME_DIR:-}" \
    "$PROJECT_DIR/tools/edl-runtime" \
    "$REPO_DIR/lang-edl-v5/edl-runtime" \
    "$REPO_DIR/edl-runtime" \
    "$HOME/Projects/lang-edl-v5/edl-runtime"; do
    [[ -n "$root" && -d "$root" ]] || continue
    if [[ -d "$root/edl.common/src/model" || -d "$root/edldomain/src/main/model" ]]; then
      [[ -d "$root/edl.common/src/model" ]] && echo "$root/edl.common/src/model"
      [[ -d "$root/edldomain/src/main/model" ]] && echo "$root/edldomain/src/main/model"
      return 0
    fi
  done
}
while IFS= read -r dir; do
  RUNTIME_MODEL_DIRS+=("$dir")
done < <(find_runtime_models)
if (( ${#RUNTIME_MODEL_DIRS[@]} > 0 )); then
  echo "==> 使用运行时模型：${RUNTIME_MODEL_DIRS[*]}"
else
  echo "警告：未找到运行时 EDL 模型；继承运行时实体的模型可能无法生成。" >&2
fi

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
if (( ${#RUNTIME_MODEL_DIRS[@]} > 0 )); then
  "$JAVA_HOME/bin/java" -jar "$COMPILER" \
    --ignore-classpath-models \
    --base-dir "$PROJECT_DIR" \
    --output-dir "$GEN_DIR" \
    --classpath "$PROJECT_DIR/target/classes:$(cat "$PROJECT_DIR/target/gen-cp.txt")" \
    "$PROJECT_DIR/src/model" \
    "${RUNTIME_MODEL_DIRS[@]}"
else
  "$JAVA_HOME/bin/java" -jar "$COMPILER" \
    --ignore-classpath-models \
    --base-dir "$PROJECT_DIR" \
    --output-dir "$GEN_DIR" \
    --classpath "$PROJECT_DIR/target/classes:$(cat "$PROJECT_DIR/target/gen-cp.txt")" \
    "$PROJECT_DIR/src/model"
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
  --ignore-classpath-models \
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
