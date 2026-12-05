import { PlusOutlined } from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Empty, Form, Modal, Select, Space, Table, Tag, Typography, message } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  advanceFilingsApi,
  type DirectFiling,
  type DirectFilingStatus,
} from '../api/reimbursement';
import { Access } from '../auth/Access';
import { PERM } from '../auth/permissions';
import { errorText, formatDate, formatMoney } from '../utils/format';
import LinkAction from '../components/LinkAction';

const STATUS_TAGS: Record<DirectFilingStatus, { color: string; text: string }> = {
  draft: { color: 'default', text: '草稿' },
  rejected: { color: 'red', text: '已驳回' },
  submitted: { color: 'processing', text: '待审批' },
  effective: { color: 'green', text: '已认账' },
  settled: { color: 'default', text: '已结清' },
  abandoned: { color: 'default', text: '已作废' },
};

// 备用金填报（步骤 10，UC-02-02 步骤 1–4、V11）：列表只呈现本人填报（REV-EXP-13）；
// 新建须引用一笔已放款且未经济结清的备用金申请，事由、归属与收款账户沿申请定格。
// 一份申请可分多张报销单；作废为终态，原借款与往来不受影响，继续报销须另起新填报。
export default function AdvanceFilingsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const [createOpen, setCreateOpen] = useState(false);
  const [applicationId, setApplicationId] = useState<number | null>(null);

  const filingsQuery = useQuery({
    queryKey: ['advance-filings', page, size],
    queryFn: () => advanceFilingsApi.list({ page, size }),
  });

  const optionsQuery = useQuery({
    queryKey: ['advance-filings', 'options'],
    queryFn: () => advanceFilingsApi.options(),
    enabled: createOpen,
  });

  const createMutation = useMutation({
    mutationFn: (payload: { applicationId: number }) => advanceFilingsApi.create(payload),
    onSuccess: async (created) => {
      setCreateOpen(false);
      setApplicationId(null);
      await queryClient.invalidateQueries({ queryKey: ['advance-filings'] });
      navigate(`/reimbursement/advance-filings/${created.id}`);
    },
    onError: (error) => message.error(errorText(error)),
  });

  const openCreate = () => {
    setApplicationId(null);
    setCreateOpen(true);
  };

  const applications = optionsQuery.data?.applications ?? [];
  const selected = applications.find((item) => item.id === applicationId) ?? null;

  const create = () => {
    if (applicationId === null) {
      message.warning('请选择要报销的备用金申请');
      return;
    }
    // 放款后系统已预建活动草稿：直接进入该单，不再新建（REV-EXP-55）
    if (selected?.activeOrderId != null) {
      setCreateOpen(false);
      setApplicationId(null);
      navigate(`/reimbursement/advance-filings/${selected.activeOrderId}`);
      return;
    }
    createMutation.mutate({ applicationId });
  };

  return (
    <PageContainer
      header={{
        title: '备用金填报',
        subTitle: '引用已放款的备用金申请整单填报消费与票据；事由、归属与收款账户沿申请定格，提交后进入报销审批',
        extra: [
          <Access key="create" permission={PERM.fileAdvance}>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              新建备用金填报
            </Button>
          </Access>,
        ],
      }}
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        {filingsQuery.isError && (
          <Alert
            type="error"
            showIcon
            message={errorText(filingsQuery.error)}
            action={
              <Button size="small" onClick={() => filingsQuery.refetch()}>
                重试
              </Button>
            }
          />
        )}
        <Table<DirectFiling>
          rowKey="id"
          loading={filingsQuery.isLoading}
          dataSource={filingsQuery.data?.items ?? []}
          locale={{
            emptyText: (
              <Empty description="还没有备用金填报">
                <Button type="primary" onClick={openCreate}>
                  新建备用金填报
                </Button>
              </Empty>
            ),
          }}
          pagination={{
            current: page + 1,
            pageSize: size,
            total: filingsQuery.data?.total ?? 0,
            showSizeChanger: true,
            onChange: (nextPage, nextSize) => {
              setPage(nextPage - 1);
              setSize(nextSize);
            },
          }}
          expandable={{
            expandedRowRender: (record) => (
              <Space direction="vertical" size={4}>
                <Typography.Text type="secondary">费用归属：{record.costCenterName ?? record.costCenter}</Typography.Text>
                <Typography.Text type="secondary">
                  收款账户：{record.receivingAccountNo ?? '-'}（{record.receivingAccountName ?? '-'}）
                </Typography.Text>
                <Typography.Text type="secondary">备用金申请编号：{record.sourceApplicationId ?? '-'}</Typography.Text>
                <Typography.Text type="secondary">提交时间：{formatDate(record.submittedAt)}</Typography.Text>
                <Typography.Text type="secondary">生效时间：{formatDate(record.effectiveAt)}</Typography.Text>
                {record.rejectedAt && (
                  <Typography.Text type="danger">
                    第 {record.roundNo} 轮驳回：{record.rejectReason ?? '-'}（{record.rejectedBy ?? '-'}，{formatDate(record.rejectedAt)}）
                  </Typography.Text>
                )}
                {record.abandonedAt && (
                  <Typography.Text type="secondary">
                    作废：{record.abandonReason ?? '未填写原因'}（{formatDate(record.abandonedAt)}）
                  </Typography.Text>
                )}
              </Space>
            ),
          }}
          columns={[
            { title: '公务事由', dataIndex: 'purpose', ellipsis: true },
            {
              title: '报销合计',
              dataIndex: 'reimburseTotal',
              width: 160,
              align: 'right',
              render: (value: number | null, record) => formatMoney(value, record.currency),
            },
            { title: '明细', dataIndex: 'lineCount', width: 80, align: 'center', render: (value: number) => `${value} 条` },
            {
              title: '状态',
              dataIndex: 'status',
              width: 120,
              render: (status: DirectFilingStatus) => (
                <Tag color={STATUS_TAGS[status].color}>{STATUS_TAGS[status].text}</Tag>
              ),
            },
            {
              title: '提交时间',
              dataIndex: 'submittedAt',
              width: 180,
              render: (value: string | null) => formatDate(value),
            },
            {
              title: '操作',
              width: 120,
              render: (_value, record) => (
                <LinkAction onClick={() => navigate(`/reimbursement/advance-filings/${record.id}`)}>
                  {record.status === 'draft' || record.status === 'rejected' ? '编辑' : '查看'}
                </LinkAction>
              ),
            },
          ]}
        />
      </Space>

      <Modal
        title="新建备用金填报"
        open={createOpen}
        okText="保存草稿并填写材料"
        confirmLoading={createMutation.isPending}
        destroyOnHidden
        onOk={create}
        onCancel={() => {
          setCreateOpen(false);
          setApplicationId(null);
        }}
      >
        {optionsQuery.isError && (
          <Alert type="error" showIcon message={errorText(optionsQuery.error)} style={{ marginBottom: 16 }} />
        )}
        <Form layout="vertical">
          <Form.Item label="备用金申请" required extra="只列本人已放款且未经济结清的申请；一份申请可分多次报销">
            <Select
              showSearch
              value={applicationId ?? undefined}
              placeholder="选择要报销的备用金申请"
              optionFilterProp="label"
              loading={optionsQuery.isLoading}
              notFoundContent={optionsQuery.isLoading ? '加载中…' : '没有可报销的备用金申请'}
              options={applications.map((item) => ({
                value: item.id,
                label: `#${item.id}｜${item.purpose}｜借款 ${formatMoney(item.amount, item.currency)}｜余额 ${formatMoney(item.balance, item.currency)}`,
              }))}
              onChange={(value: number) => setApplicationId(value)}
            />
          </Form.Item>
          {selected && (
            <Space direction="vertical" size={4} style={{ width: '100%' }}>
              <Typography.Text type="secondary">费用归属：{selected.costCenterName ?? selected.costCenter}（沿申请定格）</Typography.Text>
              <Typography.Text type="secondary">
                收款账户：{selected.receivingAccountNo ?? '-'}（{selected.receivingAccountName ?? '-'}）
              </Typography.Text>
              {selected.activeOrderId != null && (
                <Typography.Text type="warning">
                  该申请已有进行中的报销单（#{selected.activeOrderId}），确认将直接进入该单继续填报。
                </Typography.Text>
              )}
            </Space>
          )}
        </Form>
      </Modal>
    </PageContainer>
  );
}