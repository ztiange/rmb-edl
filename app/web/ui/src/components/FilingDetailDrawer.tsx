import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Drawer, Empty, Space, Table, Tag, Typography } from 'antd';
import { reimbursementApprovalsApi, type DirectFilingLine } from '../api/reimbursement';
import { errorText, formatDate, formatMoney } from '../utils/format';
import Facts from './Facts';
import { FilingStatusTag } from './Chip';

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

  return (
    <Drawer
      title={filing ? `报销单详情 #${filing.id}` : '报销单详情'}
      open={open}
      width={860}
      destroyOnHidden
      onClose={props.onClose}
      extra={
        filing ? <FilingStatusTag status={filing.status} label={filing.statusLabel} /> : null
      }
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
            <Facts
              items={[
                { label: '公务事由', value: filing.purpose ?? '-', span: true },
                { label: '费用归属', value: filing.costCenterName ?? filing.costCenter ?? '-' },
                {
                  label: '报销合计',
                  value: (
                    <span className="amount">{formatMoney(filing.reimburseTotal, filing.currency)}</span>
                  ),
                },
                {
                  label: '收款账户',
                  value: filing.receivingAccountNo
                    ? `${filing.receivingAccountNo}（${filing.receivingAccountName ?? '-'}）`
                    : '-',
                },
                { label: '提交轮次', value: filing.roundNo ? `第 ${filing.roundNo} 轮` : '-' },
                { label: '提交时间', value: formatDate(filing.submittedAt) },
                { label: '生效时间', value: formatDate(filing.effectiveAt) },
                filing.rejectedAt
                  ? {
                      label: '最近驳回',
                      span: true,
                      value: (
                        <Typography.Text type="danger">
                          {filing.rejectReason ?? '-'}（{filing.rejectedBy ?? '-'}，
                          {formatDate(filing.rejectedAt)}）
                        </Typography.Text>
                      ),
                    }
                  : null,
              ]}
            />

            <Table<DirectFilingLine>
              className="ledger"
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
                  render: (value: number, record) => (
                    <span className="amount">{formatMoney(value, record.currency)}</span>
                  ),
                },
                {
                  title: '报销金额',
                  dataIndex: 'reimburseAmount',
                  width: 125,
                  align: 'right',
                  render: (value: number, record) => (
                    <span className="amount">{formatMoney(value, record.currency)}</span>
                  ),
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

