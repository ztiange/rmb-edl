import { Button, Result, Spin } from 'antd';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import type { Permission } from './permissions';

interface RequirePermissionProps {
  permission: Permission | readonly Permission[] | null;
  children: ReactNode;
}

// 路由级权限守卫：与菜单、Access 共用 AuthContext.can 同一判定。
// 数组表示持有其一即可（统一审批工作台）；加载失败（可重试）与无权限（不可恢复）必须区分。
export function RequirePermission({ permission, children }: RequirePermissionProps) {
  const { can, canAny, permissionStatus, reloadPermissions } = useAuth();
  const navigate = useNavigate();

  if (permission === null) {
    return <>{children}</>;
  }
  if (permissionStatus === 'loading') {
    return (
      <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Spin size="large" />
      </div>
    );
  }
  if (permissionStatus === 'error') {
    return (
      <Result
        status="warning"
        title="权限加载失败"
        subTitle="未能获取当前账号的权限，请重试。"
        extra={
          <Button type="primary" onClick={() => void reloadPermissions()}>
            重试
          </Button>
        }
      />
    );
  }
  const allowed = Array.isArray(permission)
    ? canAny(permission as readonly Permission[])
    : can(permission as Permission);
  if (!allowed) {
    return (
      <Result
        status="403"
        title="无权限"
        extra={
          <Button type="primary" onClick={() => navigate('/')}>
            返回首页
          </Button>
        }
      />
    );
  }
  return <>{children}</>;
}
