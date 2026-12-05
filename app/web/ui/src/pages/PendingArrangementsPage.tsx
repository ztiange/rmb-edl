import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Empty, Popconfirm, Space, Table, Tabs, Tag, Typography, message } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { fundConfirmationApi, type MatchItem } from '../api/fundexecution';
import { tasksApi, type TaskItem } from '../api/tasks';
import { Access } from '../auth/Access';
import { PERM } from '../auth/permissions';
import TaskDetailDrawer, { taskTypeLabel } from '../components/TaskDetailDrawer';
import { errorText, formatDate, formatElapsed, formatMoney } from '../utils/format';

// 资金来源：先按业务类型（备用金 / 报销单）区分，事由作为次要文本，避免补付与放款混列时难以分辨。
function renderSource(typeLabel: string | null, description: string | null) {
  return (
    <Space direction="vertical" size={0}>
      {typeLabel && <Tag color="geekblue">{typeLabel}</Tag>}
      <Typography.Text type="secondary" ellipsis style={{ maxWidth: 320 }}>
        {description ?? '-'}
      </Typography.Text>
    </Space>
  );
}

// 资金办理与流水核对（UC-01-01 步骤 7–9、UC-13-02 主流程 / V1 / V5 / V7）：
// 待办理 → 执行确认（登记「已办理」）→ 付款即登记放款/补付，进入待核对 → 自动匹配优先、失败转人工 → 已匹配可解除。
// 待办理与待核对两页签取自统一任务清单（一条任务一行），声明与匹配在任务详情里办理；
// 已匹配是匹配组事实，不是任务，仍按匹配组查询。
export default function PendingArrangementsPage() {
  const queryClient = useQueryClient();
  // tab 由 URL 决定：便于回退与分享
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const activeTab =
    requestedTab === 'pending-match' || requestedTab === 'matched' ? requestedTab : 'pending';
  const [taskId, setTaskId] = useState<number | null>(null);

  const tasksQuery = useQuery({
    queryKey: ['tasks'],
    queryFn: () => tasksApi.list(),
  });
  const activeMatchesQuery = useQuery({
    queryKey: ['active-matches'],
    queryFn: () => fundConfirmationApi.activeMatches(),
  });

  const releaseMutation = useMutation({
    mutationFn: (id: number) => fundConfirmationApi.release(id),
    onSuccess: async () => {
      message.success('匹配已解除，安排恢复待匹配');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['tasks'] }),
        queryClient.invalidateQueries({ queryKey: ['active-matches'] }),
      ]);
    },
    onError: (error) => message.error(errorText(error)),
  });

  const tasksOf = (type: string): TaskItem[] =>
    (tasksQuery.data?.items ?? []).filter((item) => item.taskType === type);

  const taskColumns = [
    {
      title: '任务',
      key: 'task',
      width: 360,
      render: (_: unknown, record: TaskItem) => (
        <Space direction="vertical" size={0}>
          <Tag color="blue">{taskTypeLabel(record.taskType)}</Tag>
          <Typography.Text strong ellipsis style={{ maxWidth: 320 }}>
            {record.taskName}
          </Typography.Text>
          {record.description && (
            <Typography.Text type="secondary" ellipsis style={{ maxWidth: 320 }}>
              {record.description}
            </Typography.Text>
          )}
        </Space>
      ),
    },
    {
      title: '生成时间',
      dataIndex: 'since',
      width: 200,
      render: (value: string | null) => formatDate(value),
    },
    {
      title: '已等待',
      dataIndex: 'since',
      key: 'elapsed',
      width: 120,
      render: (value: string | null) => formatElapsed(value),
    },
    {
      title: '操作',
      key: 'actions',
      width: 120,
      fixed: 'right' as const,
      render: (_: unknown, record: TaskItem) => (
        <Button type="link" size="small" onClick={() => setTaskId(record.taskId)}>
          查看／办理
        </Button>
      ),
    },
  ];

  return (
    <PageContainer
      header={{
        title: '资金办理与执行确认',
        subTitle:
          '出纳执行确认（声明「已办理」）后即登记放款/补付；流水匹配用于事后核对或退款到账确认',
      }}
    >
      <Tabs
        activeKey={activeTab}
        onChange={(key) => setSearchParams(key === 'pending' ? {} : { tab: key }, { replace: true })}
        items={[
          {
            key: 'pending',
            label: '待办理',
            children: (
              <Space direction="vertical" size={16} style={{ width: '100%' }}>
                <Alert
                  type="info"
                  showIcon
                  message="网银办理完成后对安排执行确认（声明「已办理」）；付款安排确认后系统即登记放款/补付，流水随后核对"
                />
                {tasksQuery.isError && (
                  <Alert
                    type="error"
                    showIcon
                    message={errorText(tasksQuery.error)}
                    action={
                      <Button size="small" onClick={() => void tasksQuery.refetch()}>
                        重试
                      </Button>
                    }
                  />
                )}
                <Table<TaskItem>
                  rowKey="taskId"
                  loading={tasksQuery.isLoading}
                  dataSource={tasksOf('arrangementPending')}
                  locale={{ emptyText: <Empty description="当前没有待办理的资金任务" /> }}
                  pagination={false}
                  scroll={{ x: 'max-content' }}
                  columns={taskColumns}
                />
              </Space>
            ),
          },
          {
            key: 'pending-match',
            label: '待匹配',
            children: (
              <Space direction="vertical" size={16} style={{ width: '100%' }}>
                <Alert
                  type="info"
                  showIcon
                  message="以已入库流水核对执行确认：自动匹配优先，不能成立时人工选择；匹配净额须等于安排金额"
                />
                {tasksQuery.isError && (
                  <Alert
                    type="error"
                    showIcon
                    message={errorText(tasksQuery.error)}
                    action={
                      <Button size="small" onClick={() => void tasksQuery.refetch()}>
                        重试
                      </Button>
                    }
                  />
                )}
                <Table<TaskItem>
                  rowKey="taskId"
                  loading={tasksQuery.isLoading}
                  dataSource={tasksOf('arrangementMatching')}
                  locale={{ emptyText: <Empty description="当前没有待匹配的资金任务" /> }}
                  pagination={false}
                  scroll={{ x: 'max-content' }}
                  columns={taskColumns}
                />
              </Space>
            ),
          },
          {
            key: 'matched',
            label: '已匹配',
            children: (
              <Space direction="vertical" size={16} style={{ width: '100%' }}>
                <Alert
                  type="info"
                  showIcon
                  message="付款匹配在关账/证据闭环前可解除；退款匹配已用于退款登记后不得解除；解除后安排恢复待核对"
                />
                {activeMatchesQuery.isError && (
                  <Alert
                    type="error"
                    showIcon
                    message={errorText(activeMatchesQuery.error)}
                    action={
                      <Button size="small" onClick={() => void activeMatchesQuery.refetch()}>
                        重试
                      </Button>
                    }
                  />
                )}
                <Table<MatchItem>
                  rowKey="id"
                  loading={activeMatchesQuery.isLoading}
                  dataSource={activeMatchesQuery.data?.items ?? []}
                  locale={{ emptyText: <Empty description="当前没有有效的匹配组" /> }}
                  pagination={false}
                  scroll={{ x: 'max-content' }}
                  columns={[
                    {
                      title: '资金来源',
                      key: 'source',
                      width: 360,
                      render: (_: unknown, record) =>
                        renderSource(record.sourceTypeLabel, record.sourceDescription),
                    },
                    {
                      title: '资金方向',
                      dataIndex: 'fundDirectionLabel',
                      width: 180,
                      render: (value: string | null) =>
                        value ? <Tag color="blue">{value}</Tag> : '-',
                    },
                    {
                      title: '对方账户',
                      dataIndex: 'counterpartyAccount',
                      width: 200,
                      render: (value: string | null) => value ?? '-',
                    },
                    {
                      title: '安排金额',
                      dataIndex: 'arrangementAmount',
                      width: 150,
                      align: 'right',
                      render: (value: number | null, record) => formatMoney(value, record.currency),
                    },
                    {
                      title: '匹配净额',
                      dataIndex: 'netAmount',
                      width: 150,
                      align: 'right',
                      render: (value: number | null, record) => formatMoney(value, record.currency),
                    },
                    {
                      title: '流水',
                      key: 'statements',
                      width: 260,
                      render: (_: unknown, record) => (
                        <Space direction="vertical" size={0}>
                          {record.statements.map((statement) => (
                            <Typography.Text key={statement.id} type="secondary" style={{ fontSize: 12 }}>
                              {statement.bankRef} · {formatMoney(statement.amount, statement.currency)} ·{' '}
                              {statement.fundDirectionLabel}
                            </Typography.Text>
                          ))}
                        </Space>
                      ),
                    },
                    {
                      title: '确认',
                      key: 'matched',
                      width: 220,
                      render: (_: unknown, record) => (
                        <Typography.Text type="secondary">
                          {record.matchedBy ?? '-'} · {formatDate(record.matchedAt)}
                        </Typography.Text>
                      ),
                    },
                    {
                      title: '操作',
                      key: 'actions',
                      width: 120,
                      fixed: 'right',
                      render: (_: unknown, record) => (
                        <Access permission={PERM.releaseMatch}>
                          <Popconfirm
                            title="解除匹配"
                            description="整组解除后安排恢复待核对，需重新匹配；退款匹配已用于退款登记时会被拒绝"
                            okText="解除"
                            cancelText="取消"
                            onConfirm={() => releaseMutation.mutate(record.id)}
                          >
                            <Button type="link" size="small" danger loading={releaseMutation.isPending}>
                              解除匹配
                            </Button>
                          </Popconfirm>
                        </Access>
                      ),
                    },
                  ]}
                />
              </Space>
            ),
          },
        ]}
      />

      <TaskDetailDrawer taskId={taskId} onClose={() => setTaskId(null)} />
    </PageContainer>
  );
}
