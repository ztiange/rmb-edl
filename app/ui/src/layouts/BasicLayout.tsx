import { LogoutOutlined } from '@ant-design/icons';
import { ProLayout } from '@ant-design/pro-components';
import { Button, Dropdown, Spin, Typography } from 'antd';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

// 主布局：登录守卫 + 待首改分流；菜单本期仅首页，
// 业务模块菜单随用例落地按权限点（hasPermission）逐项加入。
export default function BasicLayout() {
  const { session, isLoading, logout } = useAuth();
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

  return (
    <ProLayout
      title="报销管理"
      layout="mix"
      fixSiderbar
      location={{ pathname: location.pathname }}
      route={{
        path: '/',
        routes: [{ path: '/', name: '首页' }],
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
                  try {
                    await logout();
                  } finally {
                    navigate('/login', { replace: true });
                  }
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