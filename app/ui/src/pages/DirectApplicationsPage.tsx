import { PlusOutlined } from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Empty, Form, Input, Modal, Popconfirm, Select, Space, Table, Tag, Typography, message } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  directApplicationsApi,
  type DirectApplicationItem,
  type DirectApplicationStatus,
} from '../api/authorder';
import { ApiError } from '../api/client';
import { Access } from '../auth/Access';
import { PERM } from '../auth/permissions';

// 状态只由直报形式判定：生效指针优先，其次作废终态，否则草稿（REV-EXP-24）
const STATUS_TAGS: Record<DirectApplicationStatus, { color: string; text: string }> = {
  draft: { color: 'default', text: '草稿' },
  effective: { color: 'green', text: '已生效' },
  abandoned: { color: 'default', text: '已作废' },
};

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : '网络错误，请稍后重试';
}

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-';
}

interface DraftFormValues {
  purpose: string;
  costCenter: string;
}

// 直报事由登记（UC-01-02）：本人保存草稿、整体修改、提交登记与作废草稿。
// 提交即生效并开立零余额往来账户，不留审批记录；生效后事由与费用归属定格（REV-EXP-23、REV-EXP-28）。
// 页面只呈现本人申请，不提供代办入口（REV-EXP-13）；菜单与路由守卫共用同一权限点。
export default function DirectApplicationsPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<DirectApplicationItem | null>(null);
  const [abandonTarget, setAbandonTarget] = useState<DirectApplicationItem | null>(null);
  const [form] = Form.useForm<DraftFormValues>();
  const [abandonForm] = Form.useForm<{ reason: string }>();

  const applicationsQuery = useQuery({
    queryKey: ['direct-applications', page, size],
    queryFn: () => directApplicationsApi.list({ page, size }),
  });

  // 收款账户与费用归属候选在打开表单时取用：账户来自员工档案快照，归属来自外部成本中心系统
  const optionsQuery = useQuery({
    queryKey: ['direct-applications', 'options'],
    queryFn: () => directApplicationsApi.options(),
    enabled: editorOpen,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['direct-applications'] });

  const saveMutation = useMutation({
    mutationFn: ({ id, values }: { id: number | null; values: DraftFormValues }) =>
      id === null
        ? directApplicationsApi.create(values)
        : directApplicationsApi.update(id, values),
    onSuccess: async (_data, vars) => {
      closeEditor();
      await invalidate();
      message.success(vars.id === null ? '草稿已保存' : '草稿已修改');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const submitMutation = useMutation({
    mutationFn: (id: number) => directApplicationsApi.submit(id),
    onSuccess: async () => {
      await invalidate();
      message.success('已登记生效，往来账户已开立');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const abandonMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) =>
      directApplicationsApi.abandon(id, reason),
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
    setEditorOpen(true);
  };

  const openEdit = (record: DirectApplicationItem) => {
    setEditing(record);
    form.setFieldsValue({ purpose: record.purpose, costCenter: record.costCenter });
    setEditorOpen(true);
  };

  const closeEditor = () => {
    setEditorOpen(false);
    setEditing(null);
    form.resetFields();
  };

  const save = async () => {
    const values = await form.validateFields();
    saveMutation.mutate({ id: editing?.id ?? null, values });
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
        title: '直报事由登记',
        subTitle: '本人垫付先登记公务事由与费用归属；提交即生效并开立零余额往来账户，供报销引用',
        extra: [
          <Access key="create" permission={PERM.registerDirect}>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              登记直报事由
            </Button>
          </Access>,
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
        <Table<DirectApplicationItem>
          rowKey="id"
          loading={applicationsQuery.isLoading}
          dataSource={applicationsQuery.data?.items ?? []}
          locale={{
            emptyText: (
              <Empty description="还没有登记直报事由">
                <Access permission={PERM.registerDirect}>
                  <Button type="primary" onClick={openCreate}>
                    登记直报事由
                  </Button>
                </Access>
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
                <Typography.Text type="secondary">登记时间：{formatDate(record.draftedAt)}</Typography.Text>
                <Typography.Text type="secondary">生效时间：{formatDate(record.effectiveAt)}</Typography.Text>
                {record.status === 'abandoned' && (
                  <Typography.Text type="secondary">
                    作废：{record.abandonedBy ?? '-'} · {formatDate(record.abandonedAt)}
                    {record.abandonReason ? ` · ${record.abandonReason}` : ''}
                  </Typography.Text>
                )}
              </Space>
            ),
          }}
          columns={[
            { title: '公务事由', dataIndex: 'purpose', ellipsis: true },
            { title: '费用归属', dataIndex: 'costCenterName', width: 200 },
            {
              title: '状态',
              dataIndex: 'status',
              width: 100,
              render: (status: DirectApplicationStatus) => (
                <Tag color={STATUS_TAGS[status].color}>{STATUS_TAGS[status].text}</Tag>
              ),
            },
            {
              title: '登记时间',
              dataIndex: 'draftedAt',
              width: 180,
              render: (value: string | null) => formatDate(value),
            },
            {
              title: '操作',
              width: 220,
              render: (_value, record) =>
                // 草稿可整体修改、提交或作废；生效与作废均为终态，只读展示（V1、V2）
                record.status !== 'draft' ? (
                  <span>{record.status === 'effective' ? '已生效' : '已作废'}</span>
                ) : (
                  <Space size={16}>
                    <a onClick={() => openEdit(record)}>修改</a>
                    <Popconfirm
                      title="提交后事由与费用归属定格，不可再修改"
                      okText="提交登记"
                      onConfirm={() => submitMutation.mutate(record.id)}
                    >
                      <a>提交登记</a>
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
                ),
            },
          ]}
        />
      </Space>

      <Modal
        title={editing ? '修改直报草稿' : '登记直报事由'}
        open={editorOpen}
        okText="保存草稿"
        confirmLoading={saveMutation.isPending}
        destroyOnHidden
        onOk={save}
        onCancel={closeEditor}
      >
        <Form form={form} layout="vertical" preserve={false}>
          {optionsQuery.isError && (
            <Alert type="error" showIcon message={errorText(optionsQuery.error)} style={{ marginBottom: 16 }} />
          )}
          <Form.Item label="收款账户" extra="取自员工档案，登记生效后定格；报销补付沿此账户">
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
          {!accountReady && optionsQuery.isSuccess && (
            <Alert
              type="warning"
              showIcon
              message="员工档案缺少收款账户，保存将被拒绝，请先在员工管理中补全"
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
