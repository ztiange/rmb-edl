/**
 * 工作区目录的启动配置。
 *
 * 为什么是启动配置而不是会话里选：工作区决定「@ 能提到哪些文件」「读文件工具能读哪里」，
 * 员工换一个目录是换一台机器级别的事，不该在对话中途悄悄发生。启动时定一次，
 * 之后每个会话都落在同一个目录上。
 *
 * 为什么必须显式配置：DSH 的 @ 候选与文件工具都以会话 cwd 为根，而会话 cwd 缺省会落到
 * 进程工作目录（本仓库根）。不配置就等于把仓库根当成员工的工作区——那是静默的错答案，
 * 所以这里宁可报「未配置」，也不猜一个目录。
 */
import { realpathSync, statSync } from 'node:fs'
import path from 'node:path'

/** 启动环境变量：工作区根目录（绝对路径，指向已存在的目录）。 */
export const WORKSPACE_ENV = 'RMB_WORKSPACE_DIR'

/**
 * 解析工作区配置。
 * @param {Record<string, string | undefined>} [env]
 * @param {{ realpathSync: typeof realpathSync, statSync: typeof statSync }} [fs] 测试用的文件系统替身
 * @returns {{ configured: boolean, path: string | null, error: { code: string, message: string } | null }}
 */
export function resolveWorkspaceConfig(env = process.env, fs = { realpathSync, statSync }) {
  const raw = typeof env[WORKSPACE_ENV] === 'string' ? env[WORKSPACE_ENV].trim() : ''
  if (raw === '') {
    return {
      configured: false,
      path: null,
      error: {
        code: 'workspace-not-configured',
        message:
          `未配置工作区目录：启动 DSH 实例时设置 ${WORKSPACE_ENV}（绝对路径，指向一个已存在的目录）。` +
          '未配置时不能新建会话、@ 没有文件候选、读文件工具拒绝读取。',
      },
    }
  }
  if (!path.isAbsolute(raw)) {
    return {
      configured: false,
      path: null,
      error: { code: 'workspace-path-invalid', message: `${WORKSPACE_ENV} 必须是绝对路径：${raw}` },
    }
  }
  let canonical
  try {
    canonical = fs.realpathSync(raw)
  } catch (error) {
    return {
      configured: false,
      path: null,
      error: {
        code: 'workspace-path-invalid',
        message: `${WORKSPACE_ENV} 指向的目录不存在或不可读：${raw}（${String(error?.message ?? error)}）`,
      },
    }
  }
  let stat
  try {
    stat = fs.statSync(canonical)
  } catch (error) {
    return {
      configured: false,
      path: null,
      error: {
        code: 'workspace-path-invalid',
        message: `${WORKSPACE_ENV} 指向的目录不可读：${canonical}（${String(error?.message ?? error)}）`,
      },
    }
  }
  if (!stat.isDirectory()) {
    return {
      configured: false,
      path: null,
      error: { code: 'workspace-path-invalid', message: `${WORKSPACE_ENV} 必须是目录：${canonical}` },
    }
  }
  return { configured: true, path: canonical, error: null }
}
