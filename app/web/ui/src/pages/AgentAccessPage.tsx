import { PlusOutlined } from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import {
  Alert,
  Button,
  Checkbox,
  Descriptions,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Radio,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  agentTokensApi,
  type AgentTokenPolicy,
  type AgentTokenSummary,
  type IssuedAgentToken,
} from '../api/agentTokens';
import LinkAction from '../components/LinkAction';
import { errorText, formatDate } from '../utils/format';

// 能力档位的中文说法：页面只解释能力，不解释实现；confirm 不签发，故不在此列。
const SCOPE_TEXT: Record<string, { label: string; color: string; hint: string }> = {
  read: { label: '只读', color: 'blue', hint: '读取申请、待办、余额等事实' },
  'management.read': {
    label: '管理读取',
    color: 'purple',
    hint: '读取员工、流程职责和授权角色；仍须具备相应管理权限',
  },
  propose: { label: '提议', color: 'gold', hint: '建草稿、改稿、准备提交；落锤仍要确认' },
};

// 档位用业务语言表达；上下限以服务端 /policy 为准，超出范围的档位直接不显示。
const TTL_PRESETS = [900, 3600, 86400];

function ttlLabel(seconds: number): string {
  if (seconds % 3600 === 0) {
    return `${seconds / 3600} 小时`;
  }
  if (seconds % 60 === 0) {
    return `${seconds / 60} 分钟`;
  }
  return `${seconds} 秒`;
}

function ttlOptions(policy: AgentTokenPolicy | undefined): Array<{ label: string; value: number }> {
  if (!policy) {
    return [];
  }
  const values = TTL_PRESETS.filter(
    (seconds) => seconds >= policy.minTtlSeconds && seconds <= policy.maxTtlSeconds,
  );
  // 默认值不在预设里时补一项，避免「默认有效期」在页面上没有可选档位
  if (!values.includes(policy.defaultTtlSeconds)) {
    values.push(policy.defaultTtlSeconds);
  }
  return values
    .sort((a, b) => a - b)
    .map((seconds) => ({ label: ttlLabel(seconds), value: seconds }));
}

function isExpired(token: AgentTokenSummary): boolean {
  return new Date(token.expiresAt).getTime() <= Date.now();
}

// 复制明文是一次性展示里唯一的动作；Clipboard API 不可用时退回选中复制。
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(area);
    return copied;
  }
}

// 助手接入（agent-driven plan §7-4）：员工给自己的账号签发、查看与撤销助手令牌。
// 令牌是能力凭证不是身份：页面不提供代签，也拿不回明文——明文只在签发响应里出现一次。
export default function AgentAccessPage() {
  const queryClient = useQueryClient();
  const [issueOpen, setIssueOpen] = useState(false);
  const [issued, setIssued] = useState<IssuedAgentToken | null>(null);
  const [form] = Form.useForm<{
    managementRead: boolean;
    propose: boolean;
    ttlSeconds: number;
    agentSessionId?: string;
  }>();

  const policyQuery = useQuery({
    queryKey: ['agent-token-policy'],
    queryFn: agentTokensApi.policy,
    staleTime: 5 * 60_000,
  });
  const tokensQuery = useQuery({ queryKey: ['agent-tokens'], queryFn: agentTokensApi.list });
  const policy = policyQuery.data;
  const options = useMemo(() => ttlOptions(policy), [policy]);

  const issueMutation = useMutation({
    mutationFn: (values: {
      managementRead: boolean;
      propose: boolean;
      ttlSeconds: number;
      agentSessionId?: string;
    }) => {
      const scopes = ['read'];
      if (values.managementRead) {
        scopes.push('management.read');
      }
      if (values.propose) {
        scopes.push('propose');
      }
      return agentTokensApi.issue({
        scopes,
        ttlSeconds: values.ttlSeconds,
        agentSessionId: values.agentSessionId?.trim() || null,
      });
    },
    onSuccess: async (token) => {
      setIssued(token);
      await queryClient.invalidateQueries({ queryKey: ['agent-tokens'] });
    },
    onError: (error) => message.error(errorText(error)),
  });

  const revokeMutation = useMutation({
    mutationFn: (tokenId: string) => agentTokensApi.revoke(tokenId),
    onSuccess: async () => {
      message.success('已撤销，助手下一次请求即失效');
      await queryClient.invalidateQueries({ queryKey: ['agent-tokens'] });
    },
    onError: (error) => message.error(errorText(error)),
  });

  const openIssue = () => {
    setIssued(null);
    form.resetFields();
    form.setFieldsValue({
      managementRead: false,
      propose: false,
      ttlSeconds: policy?.defaultTtlSeconds,
    });
    setIssueOpen(true);
  };

  const closeIssue = () => {
    setIssueOpen(false);
    setIssued(null);
    form.resetFields();
  };

  const submitIssue = async () => {
    const values = await form.validateFields();
    issueMutation.mutate(values);
  };

  const copy = async (text: string, label: string) => {
    const copied = await copyText(text);
    if (copied) {
      message.success(`${label}已复制`);
    } else {
      message.error('复制失败，请手动选中复制');
    }
  };

  const loadError = tokensQuery.error ?? policyQuery.error;
  const configLine = issued ? `RMB_AGENT_TOKEN=${issued.token}` : '';

  return (
    <PageContainer
      header={{
        title: '助手接入',
        subTitle: '给助手签发访问本系统的令牌',
        extra: [
          <Button
            key="issue"
            type="primary"
            icon={<PlusOutlined />}
            disabled={!policy}
            onClick={openIssue}
          >
            签发令牌
          </Button>,
        ],
      }}
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <Alert
          type="info"
          showIcon
          message="令牌把当前账号的一部分能力借给助手"
          description="助手只能读到你有权限的事实，账号停用或权限变化即时生效；令牌只在签发时显示一次，撤销后下一次请求立即失效。"
        />

        {(tokensQuery.isError || policyQuery.isError) && (
          <Alert
            type="error"
            showIcon
            message={errorText(loadError)}
            action={
              <Button
                size="small"
                onClick={() => {
                  void tokensQuery.refetch();
                  void policyQuery.refetch();
                }}
              >
                重试
              </Button>
            }
          />
        )}

        <Table<AgentTokenSummary>
          rowKey="tokenId"
          loading={tokensQuery.isLoading}
          dataSource={tokensQuery.data ?? []}
          pagination={false}
          locale={{
            emptyText: (
              <Empty description="还没有给助手签发过令牌">
                <Button type="primary" disabled={!policy} onClick={openIssue}>
                  签发令牌
                </Button>
              </Empty>
            ),
          }}
          columns={[
            {
              title: '令牌 ID',
              dataIndex: 'tokenId',
              width: 180,
              render: (tokenId: string) => <span className="mono">{tokenId}</span>,
            },
            {
              title: '能力',
              dataIndex: 'scopes',
              width: 150,
              render: (scopes: string[]) => (
                <Space size={4} wrap>
                  {scopes.map((scope) => (
                    <Tag key={scope} color={SCOPE_TEXT[scope]?.color}>
                      {SCOPE_TEXT[scope]?.label ?? scope}
                    </Tag>
                  ))}
                </Space>
              ),
            },
            {
              title: '会话标识',
              dataIndex: 'agentSessionId',
              width: 180,
              render: (value: string | null) =>
                value ? <span className="mono">{value}</span> : <span className="muted">未记录</span>,
            },
            {
              title: '签发时间',
              dataIndex: 'issuedAt',
              width: 170,
              render: (value: string) => formatDate(value),
            },
            {
              title: '到期时间',
              dataIndex: 'expiresAt',
              width: 170,
              render: (value: string) => formatDate(value),
            },
            {
              title: '最近使用',
              dataIndex: 'lastUsedAt',
              width: 170,
              render: (value: string | null) =>
                value ? formatDate(value) : <span className="muted">未使用</span>,
            },
            {
              title: '状态',
              width: 90,
              render: (_value, record) =>
                isExpired(record) ? <Tag>已过期</Tag> : <Tag color="green">有效</Tag>,
            },
            {
              title: '操作',
              width: 90,
              render: (_value, record) => (
                <Popconfirm
                  title="撤销后这张令牌立即失效，且不可恢复"
                  okText="撤销"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => revokeMutation.mutate(record.tokenId)}
                >
                  <LinkAction>撤销</LinkAction>
                </Popconfirm>
              ),
            },
          ]}
        />
      </Space>

      <Modal
        title={issued ? '令牌已签发' : '签发助手令牌'}
        open={issueOpen}
        okText="签发"
        confirmLoading={issueMutation.isPending}
        destroyOnHidden
        closable={!issued}
        maskClosable={!issued}
        keyboard={!issued}
        footer={
          issued ? (
            <Button type="primary" onClick={closeIssue}>
              我已保存，关闭
            </Button>
          ) : undefined
        }
        onOk={issued ? closeIssue : submitIssue}
        onCancel={closeIssue}
      >
        {issued ? (
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Alert
              type="warning"
              showIcon
              message="这是令牌的唯一一次显示"
              description="关闭后无法再次查看；没保存下来就只能撤销后重新签发。"
            />
            <div>
              <div className="muted">令牌</div>
              <Space.Compact style={{ width: '100%' }}>
                <Input readOnly className="mono" value={issued.token} />
                <Button onClick={() => void copy(issued.token, '令牌')}>复制</Button>
              </Space.Compact>
            </div>
            <div>
              <div className="muted">写进助手进程的环境变量</div>
              <Space.Compact style={{ width: '100%' }}>
                <Input readOnly className="mono" value={configLine} />
                <Button onClick={() => void copy(configLine, '配置')}>复制</Button>
              </Space.Compact>
            </div>
            <Descriptions
              size="small"
              column={1}
              items={[
                {
                  key: 'tokenId',
                  label: '令牌 ID',
                  children: <span className="mono">{issued.tokenId}</span>,
                },
                {
                  key: 'scopes',
                  label: '能力',
                  children: (
                    <Space size={4}>
                      {issued.scopes.map((scope) => (
                        <Tag key={scope} color={SCOPE_TEXT[scope]?.color}>
                          {SCOPE_TEXT[scope]?.label ?? scope}
                        </Tag>
                      ))}
                    </Space>
                  ),
                },
                { key: 'expiresAt', label: '到期时间', children: formatDate(issued.expiresAt) },
              ]}
            />
            <Typography.Text type="secondary">换令牌后要重启助手进程才会读到新值。</Typography.Text>
          </Space>
        ) : (
          <Form form={form} layout="vertical" preserve={false}>
            <Form.Item label="能力">
              <Space direction="vertical" size={4}>
                <Checkbox checked disabled>
                  只读（必选）：{SCOPE_TEXT.read.hint}
                </Checkbox>
                <Form.Item name="managementRead" valuePropName="checked" noStyle>
                  <Checkbox>
                    管理读取：{SCOPE_TEXT['management.read'].hint}
                  </Checkbox>
                </Form.Item>
                <Form.Item name="propose" valuePropName="checked" noStyle>
                  <Checkbox>提议：{SCOPE_TEXT.propose.hint}</Checkbox>
                </Form.Item>
              </Space>
            </Form.Item>
            <Form.Item
              name="ttlSeconds"
              label="有效期"
              rules={[{ required: true, message: '请选择有效期' }]}
            >
              <Radio.Group options={options} />
            </Form.Item>
            <Form.Item
              name="agentSessionId"
              label="会话标识（可选）"
              extra="用来分辨是哪台设备或哪个助手进程在用；留空则不记录"
            >
              <Input maxLength={128} placeholder="例如 dsh-macbook" />
            </Form.Item>
          </Form>
        )}
      </Modal>
    </PageContainer>
  );
}
