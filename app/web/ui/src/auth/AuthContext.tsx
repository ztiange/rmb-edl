import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authApi, devAuthApi, type SessionInfo } from '../api/auth';
import { ApiError } from '../api/client';
import { permCode, type Permission } from './permissions';

// 权限三态：加载中、加载失败、已就绪。UI 据此区分「还不知道」与「确实没有权限」。
export type PermissionStatus = 'loading' | 'error' | 'ready';

interface AuthState {
  session: SessionInfo | null;
  isLoading: boolean;
  permissionStatus: PermissionStatus;
  login: (accountId: string, password: string) => Promise<SessionInfo>;
  devLogin: (accountId: string) => Promise<SessionInfo>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  reloadPermissions: () => Promise<void>;
  can: (permission: Permission) => boolean;
  canAny: (permissions: readonly Permission[]) => boolean;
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

  // 权限接口 401 说明会话已失效：归一到「未登录」，交给登录守卫分流。
  // 不能留成「权限加载失败」——那会让用户以为重试就能恢复。
  useEffect(() => {
    if (permQuery.error instanceof ApiError && permQuery.error.status === 401) {
      queryClient.setQueryData(['me'], null);
    }
  }, [permQuery.error, queryClient]);

  const permissionSet = useMemo(() => new Set(permQuery.data?.permissions ?? []), [permQuery.data]);

  // 待首改账号不取权限（enabled=false），保持 loading 而不误判为「无权限」。
  const permissionStatus: PermissionStatus =
    session === null || session.passwordChangeRequired
      ? 'loading'
      : permQuery.isPending
        ? 'loading'
        : permQuery.isError
          ? 'error'
          : 'ready';

  const reloadPermissions = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ['permissions'] }),
    [queryClient],
  );

  const can = useCallback(
    (permission: Permission) => permissionStatus === 'ready' && permissionSet.has(permCode(permission)),
    [permissionStatus, permissionSet],
  );

  const canAny = useCallback(
    (permissions: readonly Permission[]) => permissions.some((permission) => can(permission)),
    [can],
  );

  const value: AuthState = {
    session,
    isLoading: meQuery.isLoading,
    permissionStatus,
    can,
    canAny,
    login: async (accountId, password) => {
      const result = await authApi.login(accountId, password);
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      await queryClient.invalidateQueries({ queryKey: ['permissions'] });
      return result;
    },
    // 开发免密登录：直接写入会话结果，避免守卫在 me 重取前把页面弹回登录页
    devLogin: async (accountId) => {
      const result = await devAuthApi.login(accountId);
      queryClient.setQueryData(['me'], result);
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
    reloadPermissions,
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
