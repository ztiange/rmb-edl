import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Descriptions, Drawer, Empty, Space, Table, Tag, Typography } from 'antd';
import {
  reimbursementApprovalsApi,
  type DirectFilingLine,
  type DirectFilingStatus,
} from '../api/reimbursement';
import { errorText, formatDate, formatMoney } from '../utils/format';

const STATUS_TAGS: Record<DirectFilingStatus, { color: string; text: string }> = {
  draft: { color: 'default', text: '草稿' },
  rejected: { color: 'red', text: '已驳回' },
  submitted: { color: 'processing', text: '待审批' },
  effective: { color: 'green', text: '已认账' },
  settled: { color: 'default', text: '已结清' },
  abandoned: { color: 'default', text: '已作废' },
};

// 消费日期是业务日期，明细列不展示时分秒（提交、驳回等时点仍按 formatDate 到秒）
function formatDay(value: string | null): string {
  return value ? new Date(value).toLocaleDateString('zh-CN') : '-';
}

// 报销单只读详情抽屉：审批人在待办里先看整单（事由、归属、明细与票据）再决定。
// 数据取自审批视角端点，与直报/备用金填报共用同一份整单投影（后端 FilingView）。
export default function FilingDetailDrawer(props: {
  approvalId: number | null;
  onClose: () => void;
}) {
  const open = props.approvalId !== null;
  const filingQuery = useQuery({
    queryKey: ['approval-filing', props.approvalId],
    queryFn: () => reimbursementApprovalsApi.filing(props.approvalId as number),
    enabled: open,
  });
  const filing = filingQuery.data;
  // 状态标签以服务端文案为准，本地色板只负责配色；出现未知状态时不致空白
  const statusTag = filing
    ? STATUS_TAGS[filing.status] ?? { color: 'default', text: filing.statusLabel ?? filing.status }
    : null;

  return (
    <Drawer
      title={filing ? `报销单详情 #${filing.id}` : '报销单详情'}
      open={open}
      width={840}
      destroyOnHidden
      onClose={props.onClose}
      extra={statusTag ? <Tag color={statusTag.color}>{statusTag.text}</Tag> : null}
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        {filingQuery.isError && (
          <Alert
            type="error"
            showIcon
            message={errorText(filingQuery.error)}
            action={
              <Button size="small" onClick={() => void filingQuery.refetch()}>
                重试
              </Button>
            }
          />
        )}
        {filing && (
          <>
            <Descriptions column={2} size="small" bordered>
              <Descriptions.Item label="公务事由" span={2}>
                {filing.purpose ?? '-'}
              </Descriptions.Item>
              <Descriptions.Item label="费用归属">
                {filing.costCenterName ?? filing.costCenter ?? '-'}
              </Descriptions.Item>
              <Descriptions.Item label="报销合计">
                {formatMoney(filing.reimburseTotal, filing.currency)}
              </Descriptions.Item>
              <Descriptions.Item label="收款账户">
                {filing.receivingAccountNo
                  ? `${filing.receivingAccountNo}（${filing.receivingAccountName ?? '-'}）`
                  : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="提交轮次">
                {filing.roundNo ? `第 ${filing.roundNo} 轮` : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="提交时间">{formatDate(filing.submittedAt)}</Descriptions.Item>
              <Descriptions.Item label="生效时间">{formatDate(filing.effectiveAt)}</Descriptions.Item>
              {filing.rejectedAt && (
                <Descriptions.Item label="最近驳回" span={2}>
                  <Typography.Text type="danger">
                    {filing.rejectReason ?? '-'}（{filing.rejectedBy ?? '-'}，
                    {formatDate(filing.rejectedAt)}）
                  </Typography.Text>
                </Descriptions.Item>
              )}
            </Descriptions>

            <Table<DirectFilingLine>
              rowKey="id"
              size="small"
              pagination={false}
              dataSource={filing.lines}
              locale={{ emptyText: <Empty description="本单没有明细" /> }}
              columns={[
                {
                  title: '消费日期',
                  dataIndex: 'occurredAt',
                  width: 110,
                  render: (value: string | null) => formatDay(value),
                },
                { title: '场景', dataIndex: 'scene', width: 150, ellipsis: true },
                { title: '类型', dataIndex: 'expenseType', width: 100, ellipsis: true },
                {
                  title: '消费金额',
                  dataIndex: 'amount',
                  width: 125,
                  align: 'right',
                  render: (value: number, record) => formatMoney(value, record.currency),
                },
                {
                  title: '报销金额',
                  dataIndex: 'reimburseAmount',
                  width: 125,
                  align: 'right',
                  render: (value: number, record) => formatMoney(value, record.currency),
                },
                {
                  title: '票据',
                  dataIndex: 'invoices',
                  width: 180,
                  render: (_value, record) =>
                    record.invoices.length === 0 ? (
                      <Typography.Text type="secondary">无</Typography.Text>
                    ) : (
                      <Space size={4} wrap>
                        {record.invoices.map((invoice) => (
                          <Tag key={invoice.id} bordered={false}>
                            {invoice.invoiceNo}
                          </Tag>
                        ))}
                      </Space>
                    ),
                },
              ]}
            />
          </>
        )}
      </Space>
    </Drawer>
  );
}
