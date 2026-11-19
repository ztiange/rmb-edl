import { api } from './client';

export interface SessionInfo {
  accountId: string;
  passwordChangeRequired: boolean;
}

export interface LoginResult extends SessionInfo {}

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