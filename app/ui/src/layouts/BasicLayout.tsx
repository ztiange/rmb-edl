import { LogoutOutlined } from '@ant-design/icons';
import { ProLayout } from '@ant-design/pro-components';
import { Button, Dropdown, Spin, Typography } from 'antd';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

// 主布局：登录守卫 + 待首改分流；菜单按权限点（hasPermission）逐项加入，
// 页面内仍以后端授权为准，菜单隐藏不作为安全边界。
export default function BasicLayout() {
  const { session, isLoading, logout, hasPermission } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (isLoading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Spin size="large" />
      </div>
    );
  }
  if (!session) {
    return <Navigate to="/login" replace />;
  }
  if (session.passwordChangeRequired) {
    return <Navigate to="/change-password" replace />;
  }

  const routes = [{ path: '/', name: '首页' }];
  if (hasPermission('accessctl:manageAccount')) {
    routes.push({ path: '/accessctl/accounts', name: '账号管理' });
  }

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