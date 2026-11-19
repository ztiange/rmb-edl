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
      // 必须显式把 ['me'] 置为 null：clear() 删除缓存后 invalidate 匹配为空，不会重取，
      // 旧 session 会留在内存里，LoginPage 守卫随即把 /login 弹回首页（退出看似无效）。
      // 置空后由 BasicLayout 的 !session 守卫统一跳转登录页，调用方无需再 navigate。
      queryClient.removeQueries({ queryKey: ['permissions'] });
      queryClient.setQueryData(['me'], null);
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