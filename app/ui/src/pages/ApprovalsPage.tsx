import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Descriptions, Empty, Form, Input, Modal, Space, Table, Tag, message } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { advanceApprovalsApi, type PendingApprovalItem } from '../api/authorder';
import { ApiError } from '../api/client';

type DecisionMode = 'approve' | 'reject';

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

// 审批工作台（步骤 5，UC-01-01 步骤 5–6）：
// 只呈现页面权限与流程职责同时成立的待办——职责指定回答「谁来做」，办理仍受审批权限约束（REV-ORG-08）。
// 批准只接受原样全额，不接收核准金额（§7）；驳回释放本轮预算占用，申请退回可修订（V3）。
export default function ApprovalsPage() {
  const queryClient = useQueryClient();
  const [decision, setDecision] = useState<{ mode: DecisionMode; record: PendingApprovalItem } | null>(null);
  const [form] = Form.useForm<{ comment: string }>();

  const approvalsQuery = useQuery({
    queryKey: ['advance-approvals'],
    queryFn: () => advanceApprovalsApi.list(),
  });

  const decideMutation = useMutation({
    mutationFn: ({ mode, id, comment }: { mode: DecisionMode; id: number; comment: string }) =>
      mode === 'approve' ? advanceApprovalsApi.approve(id, comment) : advanceApprovalsApi.reject(id, comment),
    onSuccess: async (_data, vars) => {
      setDecision(null);
      form.resetFields();
      await queryClient.invalidateQueries({ queryKey: ['advance-approvals'] });
      message.success(vars.mode === 'approve' ? '已批准，申请生效并形成放款安排' : '已驳回，申请退回可修订');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const openDecision = (mode: DecisionMode, record: PendingApprovalItem) => {
    form.resetFields();
    setDecision({ mode, record });
  };

  const submitDecision = async () => {
    if (!decision) {
      return;
    }
    const values = await form.validateFields();
    decideMutation.mutate({ mode: decision.mode, id: decision.record.id, comment: values.comment.trim() });
  };

  return (
    <PageContainer
      header={{
        title: '审批工作台',
        subTitle: '按流程职责呈现本人负责的备用金审批待办；批准只接受原样全额，驳回释放本轮预算占用',
      }}
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <Alert
          type="info"
          showIcon
          message="只呈现按流程职责指定给本人的待办；职责指定不代行业务授权，办理仍受审批权限约束（REV-ORG-08）"
        />
        {approvalsQuery.isError && (
          <Alert
            type="error"
            showIcon
            message={errorText(approvalsQuery.error)}
            action={
              <Button size="small" onClick={() => approvalsQuery.refetch()}>
                重试
              </Button>
            }
          />
        )}
        <Table<PendingApprovalItem>
          rowKey="id"
          loading={approvalsQuery.isLoading}
          dataSource={approvalsQuery.data?.items ?? []}
          locale={{ emptyText: <Empty description="当前没有待本人办理的审批" /> }}
          pagination={false}
          columns={[
            {
              title: '申请人',
              dataIndex: 'applicantName',
              width: 180,
              render: (_value, record) => (
                <Space direction="vertical" size={0}>
                  <span>{record.applicantName ?? '-'}</span>
                  <span style={{ color: 'rgba(0, 0, 0, 0.45)', fontSize: 12 }}>{record.applicantId}</span>
                </Space>
              ),
            },
            { title: '公务事由', dataIndex: 'purpose', ellipsis: true, render: (value: string | null) => value ?? '-' },
            { title: '费用归属', dataIndex: 'costCenterName', width: 200, render: (value: string | null) => value ?? '-' },
            {
              title: '申请金额',
              dataIndex: 'amount',
              width: 160,
              align: 'right',
              render: (value: number | null, record) => formatMoney(value, record.currency),
            },
            {
              title: '流程职责',
              dataIndex: 'dutyLabel',
              width: 120,
              render: (value: string | null) => <Tag color="blue">{value ?? '-'}</Tag>,
            },
            {
              title: '提交时间',
              dataIndex: 'submittedAt',
              width: 180,
              render: (value: string | null) => formatDate(value),
            },
            {
              title: '操作',
              width: 160,
              render: (_value, record) => (
                <Space size={16}>
                  <a onClick={() => openDecision('approve', record)}>批准</a>
                  <a onClick={() => openDecision('reject', record)}>驳回</a>
                </Space>
              ),
            },
          ]}
        />
      </Space>

      <Modal
        title={decision ? `${decision.mode === 'approve' ? '批准' : '驳回'}备用金申请` : ''}
        open={decision !== null}
        okText={decision?.mode === 'approve' ? '全额批准' : '驳回'}
        okButtonProps={{ danger: decision?.mode === 'reject' }}
        confirmLoading={decideMutation.isPending}
        destroyOnHidden
        onOk={submitDecision}
        onCancel={() => {
          setDecision(null);
          form.resetFields();
        }}
      >
        {decision && (
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Descriptions column={1} size="small" bordered>
              <Descriptions.Item label="申请人">
                {decision.record.applicantName ?? '-'}（{decision.record.applicantId}）
              </Descriptions.Item>
              <Descriptions.Item label="公务事由">{decision.record.purpose ?? '-'}</Descriptions.Item>
              <Descriptions.Item label="费用归属">{decision.record.costCenterName ?? '-'}</Descriptions.Item>
              <Descriptions.Item label="申请金额">
                {formatMoney(decision.record.amount, decision.record.currency)}
              </Descriptions.Item>
            </Descriptions>
            <Alert
              type={decision.mode === 'approve' ? 'success' : 'warning'}
              showIcon
              message={
                decision.mode === 'approve'
                  ? '批准按原申请金额全额通过，申请随即生效并形成放款安排'
                  : '驳回释放本轮预算占用，申请退回可修订后重新提交'
              }
            />
            <Form form={form} layout="vertical" preserve={false}>
              <Form.Item
                name="comment"
                label="审批意见"
                rules={[{ required: true, whitespace: true, message: '请填写审批意见' }]}
              >
                <Input.TextArea autoFocus rows={3} maxLength={200} showCount />
              </Form.Item>
            </Form>
          </Space>
        )}
      </Modal>
    </PageContainer>
  );
}
