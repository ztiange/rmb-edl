import { api } from './client';

// 助手接入令牌：页面通道签发、助手通道使用。服务端只存哈希，
// 明文只在签发响应里出现一次，列表与撤销都拿不到明文。
export interface AgentTokenPolicy {
  defaultTtlSeconds: number;
  minTtlSeconds: number;
  maxTtlSeconds: number;
  scopes: string[];
}

export interface AgentTokenSummary {
  tokenId: string;
  scopes: string[];
  agentSessionId: string | null;
  issuedAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}

export interface IssuedAgentToken extends AgentTokenSummary {
  token: string;
  accountId: string;
}

export interface IssueAgentTokenRequest {
  scopes: string[];
  ttlSeconds: number;
  agentSessionId?: string | null;
}

export const agentTokensApi = {
  policy: () => api.get<AgentTokenPolicy>('/api/agent-tokens/policy'),
  list: () => api.get<AgentTokenSummary[]>('/api/agent-tokens'),
  issue: (body: IssueAgentTokenRequest) => api.post<IssuedAgentToken>('/api/agent-tokens', body),
  revoke: (tokenId: string) => api.del<void>(`/api/agent-tokens/${encodeURIComponent(tokenId)}`),
};
