import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Descriptions, Empty, Form, Input, Modal, Space, Table, Tag, message } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  decideApprovalTask,
  fetchApprovalTasks,
  type ApprovalKind,
  type ApprovalTask,
  type TaskAction,
} from '../api/workflow';
import { useAuth } from '../auth/AuthContext';
import { PERM } from '../auth/permissions';
import { errorText, formatDate, formatMoney } from '../utils/format';

const SUBJECT: Record<ApprovalKind, string> = {
  advance: '备用金申请',
  reimbursement: '报销单',
};

// 破坏性/跨主体后果放在动作旁（UI 纪律 §2.4）：批准与驳回的业务影响按流程类型呈现
const CONSEQUENCE: Record<ApprovalKind, Record<string, string>> = {
  advance: {
    approve: '批准按原申请金额全额通过，申请随即生效并形成放款安排',
    reject: '驳回释放本轮预算占用，申请退回可修订后重新提交',
  },
  reimbursement: {
    approve: '整单批准后报销单即认账：冲减往来、消耗预算，差额方向形成补付安排',
    reject: '驳回后报销单回草稿，明细与征召占用保留，可修改后重提新轮次',
  },
};

const OK_TEXT: Record<ApprovalKind, Record<string, string>> = {
  advance: { approve: '全额批准', reject: '驳回' },
  reimbursement: { approve: '批准并认账', reject: '驳回' },
};

// 任务驱动审批工作台：统一呈现本人名下在办的备用金审批与报销审批任务。
// 待办归属取流程启动时的任务快照，改派职责不移动在办任务（UC-11-05 V1、WF-R6）；
// 动作由后端按任务类型声明，界面据此渲染，办理仍受业务权限约束（REV-ORG-08）。
export default function TaskWorkbenchPage() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const advanceEnabled = can(PERM.approveAdvance);
  const reimbursementEnabled = can(PERM.approveFiling);
  const [decision, setDecision] = useState<{ action: TaskAction; record: ApprovalTask } | null>(null);
  const [form] = Form.useForm<{ comment: string }>();

  const tasksQuery = useQuery({
    queryKey: ['approval-tasks', advanceEnabled, reimbursementEnabled],
    queryFn: () => fetchApprovalTasks({ advance: advanceEnabled, reimbursement: reimbursementEnabled }),
  });

  const decideMutation = useMutation({
    mutationFn: ({ record, action, comment }: { record: ApprovalTask; action: string; comment: string }) =>
      decideApprovalTask(record.kind, record.id, action, comment),
    onSuccess: async (_data, vars) => {
      setDecision(null);
      form.resetFields();
      await queryClient.invalidateQueries({ queryKey: ['approval-tasks'] });
      message.success(
        vars.action === 'approve'
          ? `已批准${SUBJECT[vars.record.kind]}`
          : `已驳回${SUBJECT[vars.record.kind]}`,
      );
    },
    onError: (error) => message.error(errorText(error)),
  });

  const openDecision = (action: TaskAction, record: ApprovalTask) => {
    form.resetFields();
    setDecision({ action, record });
  };

  const submitDecision = async () => {
    if (!decision) {
      return;
    }
    const values = await form.validateFields();
    decideMutation.mutate({
      record: decision.record,
      action: decision.action.action,
      comment: values.comment.trim(),
    });
  };

  return (
    <PageContainer
      header={{
        title: '审批工作台',
        subTitle: '本人名下在办的审批任务；职责指定不代行业务授权，办理仍受审批权限约束',
      }}
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        {tasksQuery.isError && (
          <Alert
            type="error"
            showIcon
            message={errorText(tasksQuery.error)}
            action={
              <Button size="small" onClick={() => tasksQuery.refetch()}>
                重试
              </Button>
            }
          />
        )}
        <Table<ApprovalTask>
          rowKey="key"
          loading={tasksQuery.isLoading}
          dataSource={tasksQuery.data ?? []}
          locale={{ emptyText: <Empty description="当前没有待本人办理的审批任务" /> }}
          pagination={false}
          scroll={{ x: 'max-content' }}
          expandable={{
            expandedRowRender: (record) => (
              <Descriptions column={2} size="small" bordered>
                <Descriptions.Item label="申请人">
                  {record.applicantName ?? '-'}（{record.applicantId}）
                </Descriptions.Item>
                <Descriptions.Item label="流程职责">{record.dutyLabel}</Descriptions.Item>
                <Descriptions.Item label="公务事由" span={2}>
                  {record.purpose ?? '-'}
                </Descriptions.Item>
                <Descriptions.Item label="费用归属">{record.costCenterName ?? '-'}</Descriptions.Item>
                <Descriptions.Item label="金额">
                  {formatMoney(record.amount, record.currency)}
                </Descriptions.Item>
                <Descriptions.Item label="提交时间">{formatDate(record.submittedAt)}</Descriptions.Item>
                <Descriptions.Item label="提交轮次">
                  {record.roundNo ? `第 ${record.roundNo} 轮` : '-'}
                </Descriptions.Item>
              </Descriptions>
            ),
          }}
          columns={[
            {
              title: '流程',
              dataIndex: 'taskName',
              width: 160,
              render: (value: string, record) => (
                <Tag color={record.kind === 'advance' ? 'geekblue' : 'purple'}>{value}</Tag>
              ),
            },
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
              title: '金额',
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
                  {record.actions.map((action) => (
                    <a key={action.action} onClick={() => openDecision(action, record)}>
                      {action.label}
                    </a>
                  ))}
                </Space>
              ),
            },
          ]}
        />
      </Space>

      <Modal
        title={decision ? `${decision.action.label}${SUBJECT[decision.record.kind]}` : ''}
        open={decision !== null}
        okText={decision ? OK_TEXT[decision.record.kind][decision.action.action] ?? decision.action.label : ''}
        okButtonProps={{ danger: decision?.action.action === 'reject' }}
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
              <Descriptions.Item label="金额">
                {formatMoney(decision.record.amount, decision.record.currency)}
              </Descriptions.Item>
              {decision.record.roundNo && (
                <Descriptions.Item label="提交轮次">第 {decision.record.roundNo} 轮</Descriptions.Item>
              )}
            </Descriptions>
            <Alert
              type={decision.action.action === 'approve' ? 'success' : 'warning'}
              showIcon
              message={CONSEQUENCE[decision.record.kind][decision.action.action]}
            />
            <Form form={form} layout="vertical" preserve={false}>
              <Form.Item
                name="comment"
                label="审批意见"
                rules={[{ required: decision.action.commentRequired, whitespace: true, message: '请填写审批意见' }]}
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