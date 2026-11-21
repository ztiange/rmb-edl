import { PlusOutlined } from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Empty, Form, Input, Modal, Select, Space, Table, Tag, Typography, message } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../api/client';
import {
  directFilingsApi,
  type DirectFiling,
  type DirectFilingStatus,
} from '../api/reimbursement';
import { Access } from '../auth/Access';
import { PERM } from '../auth/permissions';

const STATUS_TAGS: Record<DirectFilingStatus, { color: string; text: string }> = {
  draft: { color: 'default', text: '草稿' },
  rejected: { color: 'red', text: '已驳回' },
  submitted: { color: 'processing', text: '待审批' },
  effective: { color: 'green', text: '已认账' },
  settled: { color: 'default', text: '已结清' },
  abandoned: { color: 'default', text: '已作废' },
};

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : '网络错误，请稍后重试';
}

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-';
}

function formatMoney(value: number | null, currency?: string | null): string {
  if (value === null || value === undefined) {
    return '-';
  }
  const amount = value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency ? `${amount} ${currency}` : amount;
}

const EMPTY_FORM = { purpose: '', costCenter: '' };

// 直报填报（步骤 10，UC-02-03）：列表只呈现本人填报（REV-EXP-13）；
// 新建先落一份空草稿，再进入整页编辑器填写消费、票据与明细。
// 一次提交前不产生费用申请与往来账户；作废为终态，继续报销须另起新填报（REV-EXP-46）。
export default function DirectFilingsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const [createOpen, setCreateOpen] = useState(false);
  const [form] = Form.useForm<typeof EMPTY_FORM>();

  const filingsQuery = useQuery({
    queryKey: ['direct-filings', page, size],
    queryFn: () => directFilingsApi.list({ page, size }),
  });

  const optionsQuery = useQuery({
    queryKey: ['direct-filings', 'options'],
    queryFn: () => directFilingsApi.options(),
    enabled: createOpen,
  });

  const createMutation = useMutation({
    mutationFn: (values: typeof EMPTY_FORM) => directFilingsApi.create(values),
    onSuccess: async (created) => {
      setCreateOpen(false);
      form.resetFields();
      await queryClient.invalidateQueries({ queryKey: ['direct-filings'] });
      navigate(`/reimbursement/direct-filings/${created.id}`);
    },
    onError: (error) => message.error(errorText(error)),
  });

  const openCreate = () => {
    form.resetFields();
    setCreateOpen(true);
  };

  const create = async () => {
    const values = await form.validateFields();
    createMutation.mutate(values);
  };

  return (
    <PageContainer
      header={{
        title: '直报填报',
        subTitle: '本人整单填写公务事由、费用归属、消费与票据；一次提交同时成立费用申请、开立往来账户并提交报销单',
        extra: [
          <Access key="create" permission={PERM.fileDirect}>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              新建直报填报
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
              <Empty description="还没有直报填报">
                <Button type="primary" onClick={openCreate}>
                  新建直报填报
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
                  收款账户：{record.receivingAccountNo ?? '员工档案缺少收款账户'}（{record.receivingAccountName ?? '-'}）
                </Typography.Text>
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
                <a onClick={() => navigate(`/reimbursement/direct-filings/${record.id}`)}>
                  {record.status === 'draft' || record.status === 'rejected' ? '编辑' : '查看'}
                </a>
              ),
            },
          ]}
        />
      </Space>

      <Modal
        title="新建直报填报"
        open={createOpen}
        okText="保存草稿并填写材料"
        confirmLoading={createMutation.isPending}
        destroyOnHidden
        onOk={create}
        onCancel={() => {
          setCreateOpen(false);
          form.resetFields();
        }}
      >
        <Form form={form} layout="vertical" preserve={false}>
          {optionsQuery.isError && (
            <Alert type="error" showIcon message={errorText(optionsQuery.error)} style={{ marginBottom: 16 }} />
          )}
          <Form.Item label="收款账户" extra="取自员工档案，不可在本页修改；缺少账户时不能保存与提交">
            <Input
              readOnly
              value={
                optionsQuery.data?.receivingAccountNo
                  ? `${optionsQuery.data.receivingAccountNo}（${optionsQuery.data.receivingAccountName ?? '-'}）`
                  : '员工档案缺少收款账户'
              }
            />
          </Form.Item>
          <Form.Item
            name="purpose"
            label="公务事由"
            rules={[{ required: true, whitespace: true, message: '请输入公务事由' }]}
          >
            <Input.TextArea autoFocus rows={3} maxLength={200} showCount />
          </Form.Item>
          <Form.Item
            name="costCenter"
            label="费用归属"
            rules={[{ required: true, message: '请选择费用归属' }]}
          >
            <Select
              placeholder="选择费用归属"
              loading={optionsQuery.isLoading}
              options={(optionsQuery.data?.costCenters ?? []).map((item) => ({
                value: item.code,
                label: `${item.code} ${item.name}`,
              }))}
            />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
