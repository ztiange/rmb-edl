import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Descriptions, Empty, Form, Input, Modal, Space, Table, Tag, message } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../api/client';
import {
  reimbursementApprovalsApi,
  type PendingFilingApproval,
} from '../api/reimbursement';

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

// 报销审批工作台（步骤 11，UC-02-02 步骤 5–6、REV-EXP-47）：
// 只呈现页面权限与流程职责同时成立的待办；整单批准即公司认账并形成补付安排，
// 驳回回同一报销草稿保留征召占用，修改后重提产生新轮次待办；不支持调整核准金额。
export default function ReimbursementApprovalsPage() {
  const queryClient = useQueryClient();
  const [decision, setDecision] = useState<{ mode: DecisionMode; record: PendingFilingApproval } | null>(null);
  const [form] = Form.useForm<{ comment: string }>();

  const approvalsQuery = useQuery({
    queryKey: ['reimbursement-approvals'],
    queryFn: () => reimbursementApprovalsApi.list(),
  });

  const decideMutation = useMutation({
    mutationFn: ({ mode, id, comment }: { mode: DecisionMode; id: number; comment: string }) =>
      mode === 'approve'
        ? reimbursementApprovalsApi.approve(id, comment)
        : reimbursementApprovalsApi.reject(id, comment),
    onSuccess: async (_data, vars) => {
      setDecision(null);
      form.resetFields();
      await queryClient.invalidateQueries({ queryKey: ['reimbursement-approvals'] });
      message.success(vars.mode === 'approve' ? '已批准，报销单认账并形成补付安排' : '已驳回，报销单退回草稿可修订');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const openDecision = (mode: DecisionMode, record: PendingFilingApproval) => {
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
        title: '报销审批',
        subTitle: '按流程职责呈现本人负责的报销待办；整单批准即认账，驳回退回草稿',
      }}
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <Alert
          type="info"
          showIcon
          message="审批人按「财务审批」职责解析，只呈现指定给本人的待办；职责指定不代行业务授权（REV-EXP-47、REV-ORG-08）"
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
        <Table<PendingFilingApproval>
          rowKey="id"
          loading={approvalsQuery.isLoading}
          dataSource={approvalsQuery.data?.items ?? []}
          locale={{ emptyText: <Empty description="当前没有待本人办理的报销审批" /> }}
          pagination={false}
          // 固定列总宽超过窄视口时表内横向滚动，操作列固定在右侧保持可点
          scroll={{ x: 'max-content' }}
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
              title: '报销金额',
              dataIndex: 'amount',
              width: 160,
              align: 'right',
              render: (value: number | null, record) => formatMoney(value, record.currency),
            },
            {
              title: '轮次',
              dataIndex: 'roundNo',
              width: 90,
              render: (value: number | null) => (value ? `第 ${value} 轮` : '-'),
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
              fixed: 'right',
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
        title={decision ? `${decision.mode === 'approve' ? '批准' : '驳回'}报销单` : ''}
        open={decision !== null}
        okText={decision?.mode === 'approve' ? '批准并认账' : '驳回'}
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
              <Descriptions.Item label="报销金额">
                {formatMoney(decision.record.amount, decision.record.currency)}
              </Descriptions.Item>
              <Descriptions.Item label="提交轮次">第 {decision.record.roundNo} 轮</Descriptions.Item>
            </Descriptions>
            <Alert
              type={decision.mode === 'approve' ? 'success' : 'warning'}
              showIcon
              message={
                decision.mode === 'approve'
                  ? '整单批准后报销单即认账：冲减往来、消耗预算，差额方向形成补付安排'
                  : '驳回后报销单回草稿，明细与征召占用保留，可修改后重提新轮次'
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
