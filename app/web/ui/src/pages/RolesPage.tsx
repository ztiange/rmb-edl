import { PlusOutlined } from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import {
  Button,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Space,
  Spin,
  Switch,
  Tag,
  Typography,
  message,
} from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  catalogApi,
  rolesApi,
  type GrantStatus,
  type RoleDetail,
  type RoleItem,
  type RoleStatus,
} from '../api/accessctl';
import { ApiError } from '../api/client';
import { errorText } from '../utils/format';
import LinkAction from '../components/LinkAction';

const ROLE_TAGS: Record<RoleStatus, { color: string; text: string }> = {
  active: { color: 'green', text: '启用' },
  disabled: { color: 'default', text: '停用' },
};

// 角色与授权（UC-12-01）：左列角色，右侧授权矩阵与成员。
// 页面入口由 RequirePermission 守卫拦截；本页所有动作都需 accessctl:configure，故不再逐控件声明。
// 授权三态由控件本身表达：已启用（开关开）、已停用（开关关 + 已停用）、未授予（授予按钮）；
// 角色停用时矩阵控件整体不可操作，状态由标题标签呈现。
export default function RolesPage() {
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [memberId, setMemberId] = useState('');
  const [memberError, setMemberError] = useState<string | null>(null);
  const [createForm] = Form.useForm<{ code: string; name: string }>();

  const rolesQuery = useQuery({
    queryKey: ['roles', keyword],
    queryFn: () => rolesApi.list({ page: 0, size: 100, info: keyword || undefined }),
  });

  const detailQuery = useQuery({
    queryKey: ['role', selected],
    queryFn: () => rolesApi.detail(selected as string),
    enabled: selected !== null,
  });

  const catalogQuery = useQuery({
    queryKey: ['catalog'],
    queryFn: catalogApi.get,
  });

  const invalidateRole = async () => {
    await queryClient.invalidateQueries({ queryKey: ['roles'] });
    await queryClient.invalidateQueries({ queryKey: ['role', selected] });
    await queryClient.invalidateQueries({ queryKey: ['permissions'] });
  };

  const createMutation = useMutation({
    mutationFn: ({ code, name }: { code: string; name: string }) => rolesApi.create(code, name),
    onSuccess: async (data) => {
      setCreateOpen(false);
      createForm.resetFields();
      setSelected(data.code);
      await queryClient.invalidateQueries({ queryKey: ['roles'] });
      message.success('角色已创建');
    },
    onError: (error) => {
      if (error instanceof ApiError && (error.code === 'ROLE_CODE_TAKEN' || error.code === 'ROLE_CODE_REQUIRED')) {
        createForm.setFields([{ name: 'code', errors: [error.message] }]);
      } else if (error instanceof ApiError && error.code === 'ROLE_NAME_REQUIRED') {
        createForm.setFields([{ name: 'name', errors: [error.message] }]);
      } else {
        message.error(errorText(error));
      }
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ code, action }: { code: string; action: 'disable' | 'enable' }) =>
      action === 'disable' ? rolesApi.disable(code) : rolesApi.enable(code),
    onSuccess: async (_data, vars) => {
      await invalidateRole();
      message.success(vars.action === 'disable' ? '角色已停用，全部授权即时失效' : '角色已启用');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const grantMutation = useMutation({
    mutationFn: ({ resourceCode, actionCode }: { resourceCode: string; actionCode: string }) =>
      rolesApi.grant(selected as string, resourceCode, actionCode),
    onSuccess: async () => {
      await invalidateRole();
    },
    onError: (error) => message.error(errorText(error)),
  });

  const disableGrantMutation = useMutation({
    mutationFn: ({ resourceCode, actionCode }: { resourceCode: string; actionCode: string }) =>
      rolesApi.disableGrant(selected as string, resourceCode, actionCode),
    onSuccess: async () => {
      await invalidateRole();
    },
    onError: (error) => message.error(errorText(error)),
  });

  const revokeGrantMutation = useMutation({
    mutationFn: ({ resourceCode, actionCode }: { resourceCode: string; actionCode: string }) =>
      rolesApi.revokeGrant(selected as string, resourceCode, actionCode),
    onSuccess: async () => {
      await invalidateRole();
      message.success('授权已撤销');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const addMemberMutation = useMutation({
    mutationFn: (accountId: string) => rolesApi.addMember(selected as string, accountId),
    onSuccess: async () => {
      setMemberId('');
      setMemberError(null);
      await invalidateRole();
    },
    onError: (error) => {
      if (error instanceof ApiError && (error.code === 'ACCOUNT_NOT_FOUND' || error.code === 'ACCOUNT_ID_REQUIRED')) {
        setMemberError(error.message);
      } else {
        message.error(errorText(error));
      }
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: (accountId: string) => rolesApi.removeMember(selected as string, accountId),
    onSuccess: async () => {
      setMemberError(null);
      await invalidateRole();
    },
    onError: (error) => message.error(errorText(error)),
  });

  const roles: RoleItem[] = rolesQuery.data?.items ?? [];
  const detail: RoleDetail | undefined = detailQuery.data;
  const roleDisabled = detail?.status === 'disabled';

  const grantStatus = (resourceCode: string, actionCode: string): GrantStatus | undefined =>
    detail?.grants.find((g) => g.resourceCode === resourceCode && g.actionCode === actionCode)?.status;

  // 角色停用期间授权矩阵整体不可改：撤销与授予/停用授权保持一致，启用后再清理。
  // antd 的 Typography.Link 不输出 aria-disabled，这里显式补齐并移出 Tab 序。
  const revokeControl = (resourceCode: string, actionCode: string) =>
    roleDisabled ? (
      <Typography.Link disabled aria-disabled="true" tabIndex={-1} style={{ pointerEvents: 'none' }}>
        撤销
      </Typography.Link>
    ) : (
      <Popconfirm
        title="撤销后该授权记录被删除"
        okText="撤销"
        okButtonProps={{ danger: true }}
        onConfirm={() => revokeGrantMutation.mutate({ resourceCode, actionCode })}
      >
        <LinkAction>撤销</LinkAction>
      </Popconfirm>
    );

  const renderGrantControl = (resourceCode: string, actionCode: string) => {
    const status = grantStatus(resourceCode, actionCode);
    if (status === 'active') {
      return (
        <Space size={12}>
          <Switch
            size="small"
            checked
            disabled={roleDisabled}
            onChange={() => disableGrantMutation.mutate({ resourceCode, actionCode })}
          />
          {revokeControl(resourceCode, actionCode)}
        </Space>
      );
    }
    if (status === 'disabled') {
      return (
        <Space size={12}>
          <Switch
            size="small"
            checked={false}
            disabled={roleDisabled}
            onChange={() => grantMutation.mutate({ resourceCode, actionCode })}
          />
          <Typography.Text type="secondary">已停用</Typography.Text>
          {revokeControl(resourceCode, actionCode)}
        </Space>
      );
    }
    return (
      <Button
        size="small"
        disabled={roleDisabled}
        onClick={() => grantMutation.mutate({ resourceCode, actionCode })}
      >
        授予
      </Button>
    );
  };

  return (
    <PageContainer
      header={{
        title: '角色与授权',
        extra: [
          <Button key="create" type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
            新建角色
          </Button>,
        ],
      }}
    >
      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        <div style={{ width: 300, flex: '0 0 300px' }}>
          <Input.Search
            allowClear
            placeholder="角色码或名称"
            style={{ marginBottom: 12 }}
            onSearch={(value) => {
              setKeyword(value.trim());
            }}
          />
          {rolesQuery.isLoading ? (
            <Spin />
          ) : roles.length === 0 ? (
            <Empty description={keyword ? '没有匹配的角色' : '还没有角色'}>
              {!keyword && (
                <Button type="primary" onClick={() => setCreateOpen(true)}>
                  新建角色
                </Button>
              )}
            </Empty>
          ) : (
            <Space direction="vertical" size={4} style={{ width: '100%' }}>
              {roles.map((role) => {
                const active = role.code === selected;
                return (
                  <div
                    key={role.code}
                    onClick={() => {
                      setSelected(role.code);
                      setMemberId('');
                      setMemberError(null);
                    }}
                    style={{
                      cursor: 'pointer',
                      padding: '10px 12px',
                      borderRadius: 6,
                      background: active ? '#e6f4ff' : undefined,
                    }}
                  >
                    <Space size={8}>
                      <Typography.Text strong>{role.name}</Typography.Text>
                      <Tag color={ROLE_TAGS[role.status].color}>{ROLE_TAGS[role.status].text}</Tag>
                    </Space>
                    <div>
                      <Typography.Text type="secondary">{role.code}</Typography.Text>
                    </div>
                  </div>
                );
              })}
            </Space>
          )}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          {!selected ? (
            <Empty description="选择左侧角色查看授权与成员" />
          ) : detailQuery.isLoading ? (
            <Spin />
          ) : detailQuery.isError ? (
            <Empty description={errorText(detailQuery.error)} />
          ) : detail ? (
            <Space direction="vertical" size={20} style={{ width: '100%' }}>
              <Space size={12} wrap>
                <Typography.Title level={4} style={{ margin: 0 }}>
                  {detail.name}
                </Typography.Title>
                <Typography.Text type="secondary">{detail.code}</Typography.Text>
                <Tag color={ROLE_TAGS[detail.status].color}>{ROLE_TAGS[detail.status].text}</Tag>
                {roleDisabled ? (
                  <Button size="small" onClick={() => statusMutation.mutate({ code: detail.code, action: 'enable' })}>
                    启用
                  </Button>
                ) : (
                  <Popconfirm
                    title="停用后该角色全部授权立即失效"
                    okText="停用"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => statusMutation.mutate({ code: detail.code, action: 'disable' })}
                  >
                    <Button size="small" danger>
                      停用
                    </Button>
                  </Popconfirm>
                )}
              </Space>

              <div>
                <Typography.Text strong>授权</Typography.Text>
                {catalogQuery.isLoading ? (
                  <Spin style={{ display: 'block', marginTop: 12 }} />
                ) : (
                  <Space direction="vertical" size={16} style={{ width: '100%', marginTop: 12 }}>
                    {(catalogQuery.data?.resources ?? []).map((resource) => (
                      <div key={resource.code}>
                        <Space size={8}>
                          <Typography.Text strong>{resource.name}</Typography.Text>
                          <Typography.Text type="secondary">{resource.code}</Typography.Text>
                        </Space>
                        <Space direction="vertical" size={6} style={{ width: '100%', marginTop: 8 }}>
                          {resource.actions.map((action) => (
                            <Space key={action.code} size={12} style={{ paddingLeft: 12 }}>
                              <span style={{ display: 'inline-block', minWidth: 120 }}>{action.name}</span>
                              <Typography.Text type="secondary" style={{ minWidth: 120 }}>
                                {action.code}
                              </Typography.Text>
                              {renderGrantControl(resource.code, action.code)}
                            </Space>
                          ))}
                        </Space>
                      </div>
                    ))}
                  </Space>
                )}
              </div>

              <div>
                <Typography.Text strong>成员</Typography.Text>
                <div style={{ marginTop: 12 }}>
                  <Space direction="vertical" size={8} style={{ width: '100%' }}>
                    {detail.members.length === 0 ? (
                      <Typography.Text type="secondary">暂无成员</Typography.Text>
                    ) : (
                      detail.members.map((accountId) => (
                        <Space key={accountId} size={12}>
                          <span>{accountId}</span>
                          <LinkAction onClick={() => removeMemberMutation.mutate(accountId)}>移除</LinkAction>
                        </Space>
                      ))
                    )}
                    <Space.Compact style={{ width: 320 }}>
                      <Input
                        placeholder="账号标识"
                        value={memberId}
                        status={memberError ? 'error' : undefined}
                        onChange={(e) => {
                          setMemberId(e.target.value);
                          setMemberError(null);
                        }}
                        onPressEnter={() => {
                          if (memberId.trim()) {
                            addMemberMutation.mutate(memberId.trim());
                          }
                        }}
                      />
                      <Button
                        type="primary"
                        loading={addMemberMutation.isPending}
                        onClick={() => {
                          if (memberId.trim()) {
                            addMemberMutation.mutate(memberId.trim());
                          }
                        }}
                      >
                        添加
                      </Button>
                    </Space.Compact>
                    {memberError && <Typography.Text type="danger">{memberError}</Typography.Text>}
                  </Space>
                </div>
              </div>
            </Space>
          ) : null}
        </div>
      </div>

      <Modal
        title="新建角色"
        open={createOpen}
        okText="创建"
        confirmLoading={createMutation.isPending}
        destroyOnHidden
        onOk={async () => {
          const values = await createForm.validateFields();
          createMutation.mutate({ code: values.code.trim(), name: values.name.trim() });
        }}
        onCancel={() => {
          setCreateOpen(false);
          createForm.resetFields();
        }}
      >
        <Form form={createForm} layout="vertical" preserve={false}>
          <Form.Item
            name="code"
            label="角色码"
            rules={[{ required: true, message: '请输入角色码' }]}
          >
            <Input autoFocus maxLength={64} />
          </Form.Item>
          <Form.Item name="name" label="角色名称" rules={[{ required: true, message: '请输入角色名称' }]}>
            <Input maxLength={64} />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
