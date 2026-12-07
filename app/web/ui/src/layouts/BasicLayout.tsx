import {
  AccountBookOutlined,
  ApiOutlined,
  BankOutlined,
  CarryOutOutlined,
  FileTextOutlined,
  LogoutOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Result, Space, Spin } from 'antd';
import type { ReactNode } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { NAV_ROUTES, type NavRoute, type Permission } from '../auth/permissions';
import { tasksApi } from '../api/tasks';

// 菜单图标只给一级入口：分组标题与二级页面不带图标，避免同组图标节奏不一致。
const MENU_ICONS: Record<string, ReactNode> = {
  '/': <CarryOutOutlined />,
  '/agent-access': <ApiOutlined />,
  '/reimbursement/direct-filings': <FileTextOutlined />,
  '/advance': <AccountBookOutlined />,
  '/fundexecution': <BankOutlined />,
  '/organization': <TeamOutlined />,
  '/accessctl': <SafetyCertificateOutlined />,
};

// 应用外壳：登录守卫 → 待首改分流 → 权限闸门，再进侧栏 + 顶栏 + 内容区。
// 菜单由 NAV_ROUTES 按权限过滤，路由守卫用同一份声明与同一判定；
// 页面内仍以后端授权为准，菜单隐藏不作为安全边界。
export default function BasicLayout() {
  const { session, isLoading, permissionStatus, can, canAny, reloadPermissions, logout } = useAuth();
  const location = useLocation();

  // 顶栏待办计数与待办页共用同一查询键，不额外制造一次读取
  const tasksQuery = useQuery({
    queryKey: ['tasks'],
    queryFn: () => tasksApi.list(),
    enabled: session !== null && !session.passwordChangeRequired,
    staleTime: 30_000,
  });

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
  type MenuEntry =
    | { kind: 'group'; name: string; path: string; children: readonly NavRoute[] }
    | { kind: 'leaf'; route: NavRoute };
  const nodes = NAV_ROUTES.flatMap((node): MenuEntry[] => {
    if ('children' in node) {
      const children = node.children.filter(visible);
      return children.length === 0
        ? []
        : [{ kind: 'group', name: node.name, path: node.path, children }];
    }
    return visible(node) ? [{ kind: 'leaf', route: node }] : [];
  });

  const isActive = (path: string) =>
    path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);

  const currentNode = NAV_ROUTES.find((node) => {
    if ('children' in node) {
      return node.children.some((child) => isActive(child.path));
    }
    return isActive(node.path);
  });
  const currentName = currentNode?.name ?? '待办';
  const todoCount = tasksQuery.data?.items.length ?? 0;

  return (
    <div className="app">
      <aside className="sidebar">
        <Link to="/" className="brand">
          <span className="brand-mark">账</span>
          <span>
            <span className="brand-name">报销管理</span>
            <span className="brand-sub">RMB · EDL</span>
          </span>
        </Link>
        <nav className="nav">
          {nodes.map((entry) => {
            if (entry.kind === 'leaf') {
              return (
                <Link
                  key={entry.route.path}
                  to={entry.route.path}
                  className={`nav-item${isActive(entry.route.path) ? ' is-active' : ''}`}
                >
                  {MENU_ICONS[entry.route.path]}
                  <span>{entry.route.name}</span>
                  {entry.route.path === '/' && todoCount > 0 && <span className="nav-count">{todoCount}</span>}
                </Link>
              );
            }
            return (
              <div key={entry.path}>
                <div className="nav-group-label">{entry.name}</div>
                {entry.children.map((child) => (
                  <Link
                    key={child.path}
                    to={child.path}
                    className={`nav-item is-sub${isActive(child.path) ? ' is-active' : ''}`}
                  >
                    {child.name}
                  </Link>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="nav-foot">
          <span className="avatar">{session.accountId.slice(0, 1).toUpperCase()}</span>
          <span>
            <span className="who-name">{session.accountId}</span>
            <span className="muted"> · 已登录</span>
          </span>
          <Dropdown
            trigger={['click']}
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
            <Button type="text" size="small" className="nav-logout" icon={<LogoutOutlined />} aria-label="账号菜单" />
          </Dropdown>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="crumb">
            <span>报销管理</span>
            <span>/</span>
            <b>{currentName}</b>
          </div>
          <div className="topbar-right">
            <Link to="/" className="todo-link" title="去待办">
              待办 <span className="count">{todoCount}</span>
            </Link>
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  {
                    key: 'logout',
                    icon: <LogoutOutlined />,
                    label: '退出登录',
                    onClick: async () => {
                      await logout();
                    },
                  },
                ],
              }}
            >
              <button type="button" className="who">
                <span className="who-name">{session.accountId}</span>
                <span className="who-id">已登录</span>
              </button>
            </Dropdown>
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function FullScreenSpin() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Spin size="large" />
    </div>
  );
}
