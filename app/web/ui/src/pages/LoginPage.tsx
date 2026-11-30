import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Divider, Form, Input, Space, Typography, message } from 'antd';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ApiError } from '../api/client';
import { devAuthApi } from '../api/auth';

// 登录页（UC-12-01）：成功后按 passwordChangeRequired 分流到强制改密或首页。
// 开发环境额外提供免密快捷登录（后端 !prod 才暴露，生产为 404，区域自动隐藏）。
export default function LoginPage() {
  const { session, login, devLogin } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [quickPending, setQuickPending] = useState<string | null>(null);

  const devAccountsQuery = useQuery({
    queryKey: ['dev-accounts'],
    queryFn: devAuthApi.accounts,
    retry: false,
    staleTime: Infinity,
  });

  if (session && !session.passwordChangeRequired) {
    return <Navigate to="/" replace />;
  }
  if (session && session.passwordChangeRequired) {
    return <Navigate to="/change-password" replace />;
  }

  const onFinish = async (values: { accountId: string; password: string }) => {
    setError(null);
    setSubmitting(true);
    try {
      const result = await login(values.accountId, values.password);
      message.success('登录成功');
      navigate(result.passwordChangeRequired ? '/change-password' : '/', { replace: true });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '网络错误，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  const onQuickLogin = async (accountId: string) => {
    setError(null);
    setQuickPending(accountId);
    try {
      const result = await devLogin(accountId);
      message.success(`已以 ${accountId} 登录`);
      navigate(result.passwordChangeRequired ? '/change-password' : '/', { replace: true });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '网络错误，请稍后重试');
    } finally {
      setQuickPending(null);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#f0f2f5',
      }}
    >
      <Card style={{ width: 380 }}>
        <Typography.Title level={3} style={{ textAlign: 'center', marginBottom: 24 }}>
          报销管理
        </Typography.Title>
        {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} />}
        <Form onFinish={onFinish} size="large">
          <Form.Item name="accountId" rules={[{ required: true, message: '请输入账号' }]}>
            <Input prefix={<UserOutlined />} placeholder="账号" autoFocus />
          </Form.Item>
          <Form.Item name="password" rules={[{ required: true, message: '请输入密码' }]}>
            <Input.Password prefix={<LockOutlined />} placeholder="密码" />
          </Form.Item>
          <Form.Item>
            <Button type="primary" htmlType="submit" block loading={submitting}>
              登录
            </Button>
          </Form.Item>
        </Form>
        {devAccountsQuery.isSuccess && devAccountsQuery.data.items.length > 0 && (
          <>
            <Divider plain style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}>
              开发快捷登录（免密）
            </Divider>
            <Space wrap size={8}>
              {devAccountsQuery.data.items.map((item) => (
                <Button
                  key={item.accountId}
                  size="small"
                  loading={quickPending === item.accountId}
                  disabled={quickPending !== null && quickPending !== item.accountId}
                  onClick={() => void onQuickLogin(item.accountId)}
                >
                  {item.employeeName ? `${item.employeeName}（${item.accountId}）` : item.accountId}
                </Button>
              ))}
            </Space>
          </>
        )}
      </Card>
    </div>
  );
}