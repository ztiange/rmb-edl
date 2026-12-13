import { AgentApiError } from '../../vendor/api.mjs'

export class AccessError extends Error {}

// 仅明确允许的错误提示可进入工具结果，其他异常不透传响应体。
export function apiMessage(error: unknown, hints: { missing: string, invalid: string }) {
  if (error instanceof AgentApiError) {
    switch (error.status) {
      case 401: return '助手令牌失效，请在助手接入页重新签发并重启 DSH。'
      case 403: return '当前账号或令牌无此操作权限。'
      case 404: return hints.missing
      case 400: case 409: case 422: return hints.invalid
    }
  }
  return error instanceof AccessError ? error.message : '助手服务不可用或返回的数据无效。'
}
