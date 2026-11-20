import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Empty, Space, Table, Tag } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { pendingArrangementsApi, type PendingArrangementItem } from '../api/fundexecution';
import { ApiError } from '../api/client';

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : '网络错误，请稍后重试';
}

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-';
}

function formatMoney(value: number | null, currency: string | null): string {
  if (value === null || value === undefined) {
    return '-';
  }
  const amount = value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency ? `${amount} ${currency}` : amount;
}

// 待办理安排（步骤 5，UC-01-01 步骤 7、UC-13-02 列表）：
// 备用金申请审批生效后自动形成的放款安排，出纳据此安排付款。
// 本步骤只读呈现待办理事实；办理声明与放款登记在后续步骤开通，故不提供操作入口。
export default function PendingArrangementsPage() {
  const arrangementsQuery = useQuery({
    queryKey: ['pending-arrangements'],
    queryFn: () => pendingArrangementsApi.list(),
  });

  return (
    <PageContainer
      header={{
        title: '待办理安排',
        subTitle: '备用金申请审批生效后自动形成的放款安排，出纳据此安排付款',
      }}
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <Alert
          type="info"
          showIcon
          message="本页只呈现待办理的放款安排；办理声明与放款登记在后续步骤开通，已办理安排不再出现"
        />
        {arrangementsQuery.isError && (
          <Alert
            type="error"
            showIcon
            message={errorText(arrangementsQuery.error)}
            action={
              <Button size="small" onClick={() => arrangementsQuery.refetch()}>
                重试
              </Button>
            }
          />
        )}
        <Table<PendingArrangementItem>
          rowKey="id"
          loading={arrangementsQuery.isLoading}
          dataSource={arrangementsQuery.data?.items ?? []}
          locale={{ emptyText: <Empty description="当前没有待办理的放款安排" /> }}
          pagination={false}
          columns={[
            { title: '资金来源', dataIndex: 'sourceDescription', ellipsis: true, render: (value: string | null) => value ?? '-' },
            {
              title: '资金方向',
              dataIndex: 'fundDirectionLabel',
              width: 180,
              render: (value: string | null) => (value ? <Tag color="blue">{value}</Tag> : '-'),
            },
            {
              title: '收款账户',
              dataIndex: 'counterpartyAccount',
              width: 220,
              render: (value: string | null) => value ?? '-',
            },
            {
              title: '安排金额',
              dataIndex: 'amount',
              width: 160,
              align: 'right',
              render: (value: number | null, record) => formatMoney(value, record.currency),
            },
            {
              title: '形成时间',
              dataIndex: 'matchingDate',
              width: 180,
              render: (value: string | null) => formatDate(value),
            },
          ]}
        />
      </Space>
    </PageContainer>
  );
}
