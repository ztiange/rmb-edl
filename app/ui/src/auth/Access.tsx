import type { ReactNode } from 'react';
import { useAuth } from './AuthContext';
import type { Permission } from './permissions';

interface AccessProps {
  permission: Permission;
  children: ReactNode;
  fallback?: ReactNode;
}

// 权限显隐的唯一入口：加载中与加载失败一律不放行（fail-closed），
// 只表达「是否有权」，不表达「有权但当前不可操作」这类业务状态。
export function Access({ permission, children, fallback = null }: AccessProps) {
  const { can } = useAuth();
  return <>{can(permission) ? children : fallback}</>;
}
