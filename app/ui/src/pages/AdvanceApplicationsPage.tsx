import { PlusOutlined } from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import {
  Alert,
  Button,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  advanceApplicationsApi,
  type AdvanceApplicationItem,
  type AdvanceApplicationStatus,
  type AdvanceMaterialPayload,
} from '../api/authorder';
import { ApiError } from '../api/client';
import { PERM } from '../auth/permissions';

// 状态由备用金形式生命周期判定，审批结论单列（驳回后修订期间仍可回看上一轮结论）
const STATUS_TAGS: Record<AdvanceApplicationStatus, { color: string; text: string }> = {
  draft: { color: 'default', text: '草稿' },
  pending: { color: 'processing', text: '待审批' },
  rejected: { color: 'red', text: '已驳回' },
  awaitingFund: { color: 'green', text: '已生效 / 待放款' },
  disbursed: { color: 'cyan', text: '已放款' },
  settled: { color: 'default', text: '经济结清' },
  abandoned: { color: 'default', text: '已作废' },
};

const OUTCOME_LABELS: Record<string, string> = {
  PENDING: '待审批',
  APPROVED: '已批准（全额）',
  REJECTED: '已驳回',
};

// 编辑器三种入口：新建草稿、修改草稿（V1）、驳回后修订重提（V3）
type EditorMode = 'create' | 'edit' | 'revise';

const EDITOR_TITLES: Record<EditorMode, string> = {
  create: '新建备用金申请',
  edit: '修改备用金草稿',
  revise: '修订后重新提交审批',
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

function formatLimit(value: number | null): string {
  return value === null || value === undefined ? '未设置' : formatMoney(value);
}

// 备用金申请（步骤 5，UC-01-01 步骤 1–3、V1、V2、V3、V5、V7、V10）：
// 本人保存草稿、整体修改、提交受理、驳回后修订与作废草稿。
// 提交后额度与预算门禁不通过将被拒绝，通过则冻结方案并建立审批待办（审批在「审批工作台」办理）。
// 页面只呈现本人申请，不提供代办入口（REV-EXP-13）。
export default function AdvanceApplicationsPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const [editorMode, setEditorMode] = useState<EditorMode | null>(null);
  const [editing, setEditing] = useState<AdvanceApplicationItem | null>(null);
  const [abandonTarget, setAbandonTarget] = useState<AdvanceApplicationItem | null>(null);
  const [form] = Form.useForm<AdvanceMaterialPayload>();
  const [abandonForm] = Form.useForm<{ reason: string }>();

  const applicationsQuery = useQuery({
    queryKey: ['advance-applications', page, size],
    queryFn: () => advanceApplicationsApi.list({ page, size }),
  });

  // 收款账户、费用归属候选与额度上限在打开表单时取用：账户来自员工档案快照，归属与额度来自费控外部系统
  const optionsQuery = useQuery({
    queryKey: ['advance-applications', 'options'],
    queryFn: () => advanceApplicationsApi.options(),
    enabled: editorMode !== null,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['advance-applications'] });

  const saveMutation = useMutation({
    mutationFn: ({ mode, id, values }: { mode: EditorMode; id: number | null; values: AdvanceMaterialPayload }) => {
      if (mode === 'create' || id === null) {
        return advanceApplicationsApi.create(values);
      }
      return mode === 'revise'
        ? advanceApplicationsApi.revise(id, values)
        : advanceApplicationsApi.update(id, values);
    },
    onSuccess: async (_data, vars) => {
      closeEditor();
      await invalidate();
      message.success(
        vars.mode === 'create' ? '草稿已保存' : vars.mode === 'revise' ? '修订已保存，可提交重新审批' : '草稿已修改',
      );
    },
    onError: (error) => message.error(errorText(error)),
  });

  const submitMutation = useMutation({
    mutationFn: (id: number) => advanceApplicationsApi.submit(id),
    onSuccess: async () => {
      await invalidate();
      message.success('已提交受理，方案冻结并进入审批');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const abandonMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) =>
      advanceApplicationsApi.abandon(id, reason),
    onSuccess: async () => {
      setAbandonTarget(null);
      abandonForm.resetFields();
      await invalidate();
      message.success('草稿已作废');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    setEditorMode('create');
  };

  const openEditor = (mode: EditorMode, record: AdvanceApplicationItem) => {
    setEditing(record);
    form.resetFields();
    form.setFieldsValue({
      purpose: record.purpose,
      costCenter: record.costCenter,
      amount: record.amount,
    });
    setEditorMode(mode);
  };

  const closeEditor = () => {
    setEditorMode(null);
    setEditing(null);
    form.resetFields();
  };

  const save = async () => {
    if (editorMode === null) {
      return;
    }
    const values = await form.validateFields();
    saveMutation.mutate({ mode: editorMode, id: editing?.id ?? null, values });
  };

  const abandon = async () => {
    if (!abandonTarget) {
      return;
    }
    const values = await abandonForm.validateFields();
    abandonMutation.mutate({ id: abandonTarget.id, reason: values.reason?.trim() ?? '' });
  };

  const options = optionsQuery.data;
  const accountReady = Boolean(options?.receivingAccountNo && options?.receivingAccountName);

  return (
    <PageContainer
      header={{
        title: '备用金申请',
        subTitle: '本人填写公务事由与申请金额；提交受理后经系统内审批生效，并自动形成放款安排供出纳办理',
        extra: [
          <Button key="create" type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新建备用金申请
          </Button>,
        ],
      }}
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        {applicationsQuery.isError && (
          <Alert
            type="error"
            showIcon
            message={errorText(applicationsQuery.error)}
            action={
              <Button size="small" onClick={() => applicationsQuery.refetch()}>
                重试
              </Button>
            }
          />
        )}
        <Table<AdvanceApplicationItem>
          rowKey="id"
          loading={applicationsQuery.isLoading}
          dataSource={applicationsQuery.data?.items ?? []}
          locale={{
            emptyText: (
              <Empty description="还没有备用金申请">
                <Button type="primary" onClick={openCreate}>
                  新建备用金申请
                </Button>
              </Empty>
            ),
          }}
          pagination={{
            current: page + 1,
            pageSize: size,
            total: applicationsQuery.data?.total ?? 0,
            showSizeChanger: true,
            onChange: (nextPage, nextSize) => {
              setPage(nextPage - 1);
              setSize(nextSize);
            },
          }}
          expandable={{
            expandedRowRender: (record) => (
              <Space direction="vertical" size={4}>
                <Typography.Text type="secondary">
                  收款账户：{record.receivingAccountNo ?? '-'}（{record.receivingAccountName ?? '-'}）
                </Typography.Text>
                <Typography.Text type="secondary">保存时间：{formatDate(record.draftedAt)}</Typography.Text>
                <Typography.Text type="secondary">提交时间：{formatDate(record.submittedAt)}</Typography.Text>
                <Typography.Text type="secondary">生效时间：{formatDate(record.effectiveAt)}</Typography.Text>
                <Typography.Text type="secondary">
                  审批结论：
                  {record.approvalOutcome
                    ? (OUTCOME_LABELS[record.approvalOutcome] ?? record.approvalOutcome)
                    : '尚无审批流程'}
                </Typography.Text>
              </Space>
            ),
          }}
          columns={[
            { title: '公务事由', dataIndex: 'purpose', ellipsis: true },
            { title: '费用归属', dataIndex: 'costCenterName', width: 200, render: (value: string | null) => value ?? '-' },
            {
              title: '申请金额',
              dataIndex: 'amount',
              width: 160,
              align: 'right',
              render: (value: number | null, record) => formatMoney(value, record.currency),
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 140,
              render: (status: AdvanceApplicationStatus) => (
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
              width: 220,
              render: (_value, record) => {
                // 草稿可整体修改、提交或作废（V1、V2）；驳回后可修订重提（V3）；其余状态只读
                if (record.status === 'draft') {
                  return (
                    <Space size={16}>
                      <a onClick={() => openEditor('edit', record)}>修改</a>
                      <Popconfirm
                        title="提交后方案冻结并进入审批，不能再修改"
                        okText="提交受理"
                        onConfirm={() => submitMutation.mutate(record.id)}
                      >
                        <a>提交受理</a>
                      </Popconfirm>
                      <a
                        onClick={() => {
                          abandonForm.resetFields();
                          setAbandonTarget(record);
                        }}
                      >
                        作废
                      </a>
                    </Space>
                  );
                }
                if (record.status === 'rejected') {
                  return <a onClick={() => openEditor('revise', record)}>修订重提</a>;
                }
                return <span>{record.statusLabel}</span>;
              },
            },
          ]}
        />
      </Space>

      <Modal
        title={editorMode ? EDITOR_TITLES[editorMode] : ''}
        open={editorMode !== null}
        okText={editorMode === 'revise' ? '保存修订' : '保存草稿'}
        confirmLoading={saveMutation.isPending}
        destroyOnHidden
        onOk={save}
        onCancel={closeEditor}
      >
        <Form form={form} layout="vertical" preserve={false}>
          {optionsQuery.isError && (
            <Alert type="error" showIcon message={errorText(optionsQuery.error)} style={{ marginBottom: 16 }} />
          )}
          <Form.Item label="收款账户" extra="取自员工档案；申请生效后放款沿此账户">
            <Input
              readOnly
              value={
                options?.receivingAccountNo
                  ? `${options.receivingAccountNo}（${options.receivingAccountName ?? '-'}）`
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
            name="amount"
            label="申请金额（CNY）"
            rules={[{ required: true, message: '请输入申请金额' }]}
          >
            <InputNumber
              style={{ width: '100%' }}
              min={0.01}
              precision={2}
              placeholder="大于零的申请金额"
              addonAfter="元"
            />
          </Form.Item>
          <Form.Item
            name="costCenter"
            label="费用归属"
            rules={[{ required: true, message: '请选择费用归属' }]}
          >
            <Select
              placeholder="选择费用归属"
              loading={optionsQuery.isLoading}
              options={(options?.costCenters ?? []).map((item) => ({
                value: item.code,
                label: `${item.code} ${item.name}`,
              }))}
            />
          </Form.Item>
          {options && (
            <Alert
              type="info"
              showIcon
              message={`单笔上限 ${formatLimit(options.singleLimit)}；未核销笔数上限 ${options.outstandingCountLimit ?? '未设置'}；未核销金额上限 ${formatLimit(options.outstandingAmountLimit)}`}
              description="额度与部门预算在提交受理时校验，不通过将被拒绝"
            />
          )}
          {!accountReady && optionsQuery.isSuccess && (
            <Alert
              type="warning"
              showIcon
              style={{ marginTop: 16 }}
              message="员工档案缺少收款账户，提交将被拒绝，请先在员工管理中补全"
            />
          )}
        </Form>
      </Modal>

      <Modal
        title={abandonTarget ? `作废草稿 ${abandonTarget.id}` : '作废草稿'}
        open={abandonTarget !== null}
        okText="作废"
        okButtonProps={{ danger: true }}
        confirmLoading={abandonMutation.isPending}
        destroyOnHidden
        onOk={abandon}
        onCancel={() => {
          setAbandonTarget(null);
          abandonForm.resetFields();
        }}
      >
        <Alert
          type="warning"
          showIcon
          message="作废后不可再提交，需要时请另起新申请"
          style={{ marginBottom: 16 }}
        />
        <Form form={abandonForm} layout="vertical" preserve={false}>
          <Form.Item name="reason" label="放弃原因" extra="随申请留痕，便于日后追溯">
            <Input autoFocus maxLength={200} />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
