import { PlusOutlined } from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Empty, Form, Input, Modal, Popconfirm, Result, Space, Table, Tag, message } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { accountsApi, type AccountItem, type AccountStatus } from '../api/accessctl';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';

const MANAGE_PERMISSION = 'accessctl:manageAccount';
const PASSWORD_HINT = '8-64 位，须同时包含字母和数字';
const PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*\d).{8,64}$/;

const STATUS_TAGS: Record<AccountStatus, { color: string; text: string }> = {
  passwordChangeRequired: { color: 'orange', text: '待首改' },
  active: { color: 'green', text: '正常' },
  inactive: { color: 'default', text: '停用' },
};

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : '网络错误，请稍后重试';
}

// 账号管理（UC-12-02 流程 B/C/D）：列表、开通、重置临时密码、停用与启用。
// 菜单与页面入口依据权限点；无权限直链显示 403。
export default function AccountsPage() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const [keyword, setKeyword] = useState('');
  const [provisionOpen, setProvisionOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<AccountItem | null>(null);
  const [provisionForm] = Form.useForm<{ accountId: string }>();
  const [resetForm] = Form.useForm<{ temporaryPassword: string; confirm: string }>();

  const canManage = hasPermission(MANAGE_PERMISSION);
  const accountsQuery = useQuery({
    queryKey: ['accounts', page, size, keyword],
    queryFn: () => accountsApi.list({ page, size, accountId: keyword || undefined }),
    enabled: canManage,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['accounts'] });

  const provisionMutation = useMutation({
    mutationFn: (accountId: string) => accountsApi.provision(accountId),
    onSuccess: async () => {
      setProvisionOpen(false);
      provisionForm.resetFields();
      await invalidate();
      message.success('已开通，须重置临时密码后交付');
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'ACCOUNT_ID_TAKEN') {
        provisionForm.setFields([{ name: 'accountId', errors: [error.message] }]);
      } else {
        message.error(errorText(error));
      }
    },
  });

  const resetMutation = useMutation({
    mutationFn: ({ accountId, password }: { accountId: string; password: string }) =>
      accountsApi.resetPassword(accountId, password),
    onSuccess: async () => {
      setResetTarget(null);
      resetForm.resetFields();
      await invalidate();
      message.success('临时密码已更新，账号下次登录须改密');
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'WEAK_PASSWORD') {
        resetForm.setFields([{ name: 'temporaryPassword', errors: [error.message] }]);
      } else {
        message.error(errorText(error));
      }
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ accountId, action }: { accountId: string; action: 'disable' | 'enable' }) =>
      action === 'disable' ? accountsApi.disable(accountId) : accountsApi.enable(accountId),
    onSuccess: async (_data, vars) => {
      await invalidate();
      message.success(vars.action === 'disable' ? '已停用' : '已启用');
    },
    onError: (error) => message.error(errorText(error)),
  });

  if (!canManage) {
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

  const submitProvision = async () => {
    const values = await provisionForm.validateFields();
    provisionMutation.mutate(values.accountId.trim());
  };

  const submitReset = async () => {
    if (!resetTarget) {
      return;
    }
    const values = await resetForm.validateFields();
    resetMutation.mutate({ accountId: resetTarget.accountId, password: values.temporaryPassword });
  };

  return (
    <PageContainer
      header={{
        title: '账号管理',
        extra: [
          <Button
            key="provision"
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setProvisionOpen(true)}
          >
            开通账号
          </Button>,
        ],
      }}
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <Input.Search
          allowClear
          placeholder="账号标识"
          style={{ width: 240 }}
          onSearch={(value) => {
            setKeyword(value.trim());
            setPage(0);
          }}
        />
        {accountsQuery.isError && (
          <Alert
            type="error"
            showIcon
            message={errorText(accountsQuery.error)}
            action={
              <Button size="small" onClick={() => accountsQuery.refetch()}>
                重试
              </Button>
            }
          />
        )}
        <Table<AccountItem>
          rowKey="accountId"
          loading={accountsQuery.isLoading}
          dataSource={accountsQuery.data?.items ?? []}
          locale={{
            emptyText: keyword ? (
              <Empty description="没有匹配的账号" />
            ) : (
              <Empty description="还没有账号">
                <Button type="primary" onClick={() => setProvisionOpen(true)}>
                  开通账号
                </Button>
              </Empty>
            ),
          }}
          pagination={{
            current: page + 1,
            pageSize: size,
            total: accountsQuery.data?.total ?? 0,
            showSizeChanger: true,
            onChange: (nextPage, nextSize) => {
              setPage(nextPage - 1);
              setSize(nextSize);
            },
          }}
          columns={[
            { title: '账号', dataIndex: 'accountId' },
            {
              title: '状态',
              dataIndex: 'status',
              width: 120,
              render: (status: AccountStatus) => (
                <Tag color={STATUS_TAGS[status].color}>{STATUS_TAGS[status].text}</Tag>
              ),
            },
            {
              title: '操作',
              width: 220,
              render: (_value, record) => (
                <Space size={16}>
                  {/* 流程 B 步骤 1：停用账号须先启用，不提供注定被拒的操作入口 */}
                  {record.status !== 'inactive' && (
                    <a
                      onClick={() => {
                        resetForm.resetFields();
                        setResetTarget(record);
                      }}
                    >
                      重置临时密码
                    </a>
                  )}
                  {record.status === 'inactive' ? (
                    <a onClick={() => statusMutation.mutate({ accountId: record.accountId, action: 'enable' })}>
                      启用
                    </a>
                  ) : (
                    <Popconfirm
                      title="停用后该账号立即失去访问能力"
                      okText="停用"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => statusMutation.mutate({ accountId: record.accountId, action: 'disable' })}
                    >
                      <a>停用</a>
                    </Popconfirm>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Space>

      <Modal
        title="开通账号"
        open={provisionOpen}
        okText="开通"
        confirmLoading={provisionMutation.isPending}
        destroyOnHidden
        onOk={submitProvision}
        onCancel={() => {
          setProvisionOpen(false);
          provisionForm.resetFields();
        }}
      >
        <Form form={provisionForm} layout="vertical" preserve={false}>
          <Form.Item
            name="accountId"
            label="账号标识"
            rules={[{ required: true, message: '请输入账号标识' }]}
          >
            <Input autoFocus maxLength={64} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={resetTarget ? `重置 ${resetTarget.accountId} 的临时密码` : '重置临时密码'}
        open={resetTarget !== null}
        okText="重置"
        confirmLoading={resetMutation.isPending}
        destroyOnHidden
        onOk={submitReset}
        onCancel={() => {
          setResetTarget(null);
          resetForm.resetFields();
        }}
      >
        <Form form={resetForm} layout="vertical" preserve={false}>
          <Form.Item
            name="temporaryPassword"
            label="临时密码"
            extra={PASSWORD_HINT}
            rules={[
              { required: true, message: '请输入临时密码' },
              { pattern: PASSWORD_PATTERN, message: PASSWORD_HINT },
            ]}
          >
            <Input.Password autoFocus />
          </Form.Item>
          <Form.Item
            name="confirm"
            label="确认临时密码"
            dependencies={['temporaryPassword']}
            rules={[
              { required: true, message: '请再次输入临时密码' },
              ({ getFieldValue }) => ({
                validator(_rule, value) {
                  return !value || getFieldValue('temporaryPassword') === value
                    ? Promise.resolve()
                    : Promise.reject(new Error('两次输入的临时密码不一致'));
                },
              }),
            ]}
          >
            <Input.Password />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
