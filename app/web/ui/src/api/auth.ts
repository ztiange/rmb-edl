import { api } from './client';

export interface SessionInfo {
  accountId: string;
  passwordChangeRequired: boolean;
}

export interface LoginResult extends SessionInfo {}

// 开发免密快捷登录（仅 !prod 且后端开启 app.dev.quick-login 时可用；生产返回 404）
export interface DevAccount {
  accountId: string;
  employeeName: string | null;
}

export const devAuthApi = {
  accounts: () => api.get<{ items: DevAccount[] }>('/api/auth/dev/accounts'),
  login: (accountId: string) => api.post<SessionInfo>('/api/auth/dev/login', { accountId }),
};

export const authApi = {
  login: (accountId: string, password: string) =>
    api.post<LoginResult>('/api/auth/login', { accountId, password }),
  logout: () => api.post<{ ok: boolean }>('/api/auth/logout'),
  me: () => api.get<SessionInfo>('/api/auth/me'),
  changePassword: (oldPassword: string, newPassword: string) =>
    api.post<{ ok: boolean; passwordChangeRequired: boolean }>('/api/auth/change-password', {
      oldPassword,
      newPassword,
    }),
  permissions: () => api.get<{ permissions: string[] }>('/api/auth/permissions'),
};