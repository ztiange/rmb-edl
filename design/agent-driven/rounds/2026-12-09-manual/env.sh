#!/usr/bin/env bash
# 本轮（2026-12-09 手工测试）环境变量。用法：source env.sh
#
# 为什么必须覆盖 RMB_DB_PORT：scripts/rmb-slot.sh 按 worktree 路径哈希算端口，
# 本 worktree 的哈希落在 6070，恰好与另一个槽位的容器端口相同；本槽自制容器
# rmb-postgres-a236a7-rmb-edl 发布在 6080，脚本不带覆盖会连到别人的库。

export RMB_DB_PORT=6080
export RMB_WORKSPACE_DIR_E1001=/Users/zhangtiange/rmb-files-e1001
export RMB_WORKSPACE_DIR_E1002=/Users/zhangtiange/rmb-files-e1002
export RMB_RUN_DIR=/tmp/rmb-run-a236a7-rmb-edl
export RMB_WS_STATE="$RMB_RUN_DIR/workspace"
# scripts/rmb-workspace.sh 里的 start 依赖 dsh 在 PATH 上（不在默认 PATH 里）
export PATH="$HOME/.npm-global/bin:$PATH"

# 千问 Token Plan（中国区）模型接入：DSH 的 llm-pi-ai 路由按 env 名读 key。
# key 只在运行目录的私密文件里（600），不入仓库；文件缺失时不导出，DSH 会报 MISSING_CREDENTIAL。
QWEN_KEY_FILE="$RMB_WS_STATE/secrets/dashscope.key"
if [ -r "$QWEN_KEY_FILE" ]; then
  export QWEN_TOKEN_PLAN_CN_API_KEY="$(cat "$QWEN_KEY_FILE")"
fi
