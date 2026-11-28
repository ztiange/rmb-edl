import {
  AccountBookOutlined,
  BankOutlined,
  CarryOutOutlined,
  FileTextOutlined,
  LogoutOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
} from "@ant-design/icons";
import { ProLayout } from '@ant-design/pro-components';
import { Button, Dropdown, Result, Space, Spin } from 'antd';
import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { NAV_ROUTES, type NavRoute, type Permission } from '../auth/permissions';

// 菜单图标按一级菜单声明：侧栏折叠时只显示一级图标，缺图标会退化成名称首字；
// 二级页面在展开态只显示名称，无需图标。
const MENU_ICONS: Record<string, ReactNode> = {
  "/": <CarryOutOutlined />,
  "/reimbursement/direct-filings": <FileTextOutlined />,
  "/advance": <AccountBookOutlined />,
  "/fundexecution": <BankOutlined />,
  "/organization": <TeamOutlined />,
  "/accessctl": <SafetyCertificateOutlined />,
};

// 主布局：登录守卫 → 待首改分流 → 权限闸门。
// 菜单由 NAV_ROUTES 按权限过滤，路由守卫用同一份声明与同一判定；
// 页面内仍以后端授权为准，菜单隐藏不作为安全边界。
export default function BasicLayout() {
  const { session, isLoading, permissionStatus, can, canAny, reloadPermissions, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (isLoading) {
    return <FullScreenSpin />;
  }
  if (!session) {
    return <Navigate to="/login" replace />;
  }
  // 待首改分流必须先于权限等待：该阶段不取权限，等下去会永远停在加载态。
  if (session.passwordChangeRequired) {
    return <Navigate to="/change-password" replace />;
  }
  // 权限未就绪前不渲染菜单与页面：既避免无权项闪现，也让页面内的 Access 不误判。
  if (permissionStatus === 'loading') {
    return <FullScreenSpin />;
  }
  if (permissionStatus === 'error') {
    return (
      <Result
        status="warning"
        title="权限加载失败"
        subTitle="未能获取当前账号的权限，请重试或重新登录。"
        extra={
          <Space>
            <Button type="primary" onClick={() => void reloadPermissions()}>
              重试
            </Button>
            <Button onClick={() => void logout()}>退出登录</Button>
          </Space>
        }
      />
    );
  }

  const visible = (route: NavRoute) => {
    if (route.permission === null) {
      return true;
    }
    return Array.isArray(route.permission)
      ? canAny(route.permission as readonly Permission[])
      : can(route.permission as Permission);
  };

  // 菜单按模块生成两级：分组自身不持权限，全部子项不可见时整组隐藏，
  // 避免出现点进去只有空子菜单的一级菜单项。
  const routes = NAV_ROUTES.flatMap((node) => {
    if ('children' in node) {
      const children = node.children
        .filter(visible)
        .map(({ path, name }) => ({ path, name }));
      if (children.length === 0) {
        return [];
      }
      return [{ path: node.path, name: node.name, icon: MENU_ICONS[node.path], routes: children }];
    }
    return visible(node)
      ? [{ path: node.path, name: node.name, icon: MENU_ICONS[node.path] }]
      : [];
  });

  return (
    <ProLayout
      title="报销管理"
      layout="mix"
      fixSiderbar
      location={{ pathname: location.pathname }}
      route={{
        path: '/',
        routes,
      }}
      menuItemRender={(item, dom) => (
        <a onClick={() => navigate(item.path ?? '/')}>{dom}</a>
      )}
      actionsRender={() => [
        <Dropdown
          key="user"
          menu={{
            items: [
              {
                key: 'logout',
                icon: <LogoutOutlined />,
                label: '退出登录',
                onClick: async () => {
                  // 登出后 session 置空，由本组件的 !session 守卫统一跳转登录页
                  await logout();
                },
              },
            ],
          }}
        >
          <Button type="text">{session.accountId}</Button>
        </Dropdown>,
      ]}
    >
      <Outlet />
    </ProLayout>
  );
}

function FullScreenSpin() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Spin size="large" />
    </div>
  );
}
