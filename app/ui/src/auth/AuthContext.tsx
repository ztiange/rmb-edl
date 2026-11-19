import { createContext, useContext, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authApi, type SessionInfo } from '../api/auth';
import { ApiError } from '../api/client';

interface AuthState {
  session: SessionInfo | null;
  isLoading: boolean;
  permissions: string[];
  login: (accountId: string, password: string) => Promise<SessionInfo>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  hasPermission: (code: string) => boolean;
}

const AuthContext = createContext<AuthState | null>(null);

// 会话状态以 GET /api/auth/me 为唯一来源；401 视为未登录（不重试）。
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const meQuery = useQuery({
    queryKey: ['me'],
    queryFn: authApi.me,
    retry: false,
    staleTime: 30_000,
  });

  const session = meQuery.isSuccess ? meQuery.data : null;

  const permQuery = useQuery({
    queryKey: ['permissions'],
    queryFn: authApi.permissions,
    enabled: session !== null && !session.passwordChangeRequired,
    retry: false,
  });

  const value: AuthState = {
    session,
    isLoading: meQuery.isLoading,
    permissions: permQuery.data?.permissions ?? [],
    login: async (accountId, password) => {
      const result = await authApi.login(accountId, password);
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      await queryClient.invalidateQueries({ queryKey: ['permissions'] });
      return result;
    },
    logout: async () => {
      try {
        await authApi.logout();
      } catch (e) {
        // 会话已失效时后端返回 401：视为已登出，不阻断本地清理与导航
        if (!(e instanceof ApiError && e.status === 401)) {
          throw e;
        }
      }
      queryClient.clear();
      await queryClient.invalidateQueries({ queryKey: ['me'] });
    },
    refresh: async () => {
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      await queryClient.invalidateQueries({ queryKey: ['permissions'] });
    },
    hasPermission: (code) => (permQuery.data?.permissions ?? []).includes(code),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth 必须在 AuthProvider 内使用');
  }
  return ctx;
}