import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Empty, Form, Modal, Select, Space, Table, Tag, Typography, message } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { dutiesApi, type DutyItem } from '../api/organization';
import { ApiError } from '../api/client';

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : '网络错误，请稍后重试';
}

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-';
}

// 流程职责配置（步骤 5，UC-11-05、REV-ORG-08）：
// 职责码随版本由代码声明（财务审批、出纳），运行期只做员工指定，不增删职责。
// 一职责至多一名员工、允许一人多职；指定只回答「谁来做」，不赋业务办理权限，在办任务不改派（V1–V3）。
export default function DutiesPage() {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<DutyItem | null>(null);
  const [keyword, setKeyword] = useState('');
  const [form] = Form.useForm<{ employeeId: string }>();

  const dutiesQuery = useQuery({
    queryKey: ['duties'],
    queryFn: () => dutiesApi.list(),
  });

  // 候选在职员工：按姓名模糊筛选，打开弹窗时取前若干名
  const candidatesQuery = useQuery({
    queryKey: ['duties', 'candidates', keyword],
    queryFn: () => dutiesApi.candidates(keyword || undefined),
    enabled: target !== null,
  });

  const assignMutation = useMutation({
    mutationFn: ({ code, employeeId }: { code: string; employeeId: string }) => dutiesApi.assign(code, employeeId),
    onSuccess: async () => {
      setTarget(null);
      setKeyword('');
      form.resetFields();
      await queryClient.invalidateQueries({ queryKey: ['duties'] });
      message.success('已保存流程职责指定');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const openAssign = (record: DutyItem) => {
    form.resetFields();
    setKeyword('');
    setTarget(record);
  };

  const submitAssign = async () => {
    if (!target) {
      return;
    }
    const values = await form.validateFields();
    assignMutation.mutate({ code: target.code, employeeId: values.employeeId });
  };

  return (
    <PageContainer
      header={{
        title: '流程职责配置',
        subTitle: '为财务审批、出纳两个流程职责指定负责员工；职责码随版本声明，运行期不增删',
      }}
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <Alert
          type="info"
          showIcon
          message="职责指定只回答「谁来做」，不赋业务办理权限；一个职责至多一名员工，允许一人多职，在办任务不改派（UC-11-05 V1–V3）"
        />
        {dutiesQuery.isError && (
          <Alert
            type="error"
            showIcon
            message={errorText(dutiesQuery.error)}
            action={
              <Button size="small" onClick={() => dutiesQuery.refetch()}>
                重试
              </Button>
            }
          />
        )}
        <Table<DutyItem>
          rowKey="code"
          loading={dutiesQuery.isLoading}
          dataSource={dutiesQuery.data?.items ?? []}
          locale={{ emptyText: <Empty description="没有可配置的流程职责" /> }}
          pagination={false}
          columns={[
            {
              title: '流程职责',
              dataIndex: 'label',
              width: 220,
              render: (_value, record) => (
                <Space direction="vertical" size={0}>
                  <span>{record.label}</span>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {record.code}
                  </Typography.Text>
                </Space>
              ),
            },
            {
              title: '当前负责员工',
              dataIndex: 'assigneeName',
              render: (_value, record) =>
                record.assigneeName ? (
                  <Space size={8}>
                    <span>{record.assigneeName}</span>
                    <Typography.Text type="secondary">{record.assigneeEmployeeId}</Typography.Text>
                  </Space>
                ) : (
                  <Tag color="default">未指定</Tag>
                ),
            },
            {
              title: '指定时间',
              dataIndex: 'assignedAt',
              width: 180,
              render: (value: string | null) => formatDate(value),
            },
            {
              title: '操作',
              width: 140,
              render: (_value, record) => (
                <a onClick={() => openAssign(record)}>{record.assigneeEmployeeId ? '换派' : '指定负责员工'}</a>
              ),
            },
          ]}
        />
      </Space>

      <Modal
        title={target ? `指定「${target.label}」负责员工` : '指定负责员工'}
        open={target !== null}
        okText="保存指定"
        confirmLoading={assignMutation.isPending}
        destroyOnHidden
        onOk={submitAssign}
        onCancel={() => {
          setTarget(null);
          setKeyword('');
          form.resetFields();
        }}
      >
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          {target?.assigneeEmployeeId && (
            <Alert
              type="warning"
              showIcon
              message={`当前由 ${target.assigneeName ?? '-'}（${target.assigneeEmployeeId}）负责；保存后立即用于新提交的审批，在办任务仍归原负责人`}
            />
          )}
          <Form form={form} layout="vertical" preserve={false}>
            <Form.Item
              name="employeeId"
              label="负责员工"
              rules={[{ required: true, message: '请选择负责员工' }]}
              extra="只列在职员工，按姓名搜索"
            >
              <Select
                showSearch
                filterOption={false}
                placeholder="输入姓名搜索在职员工"
                loading={candidatesQuery.isLoading}
                onSearch={setKeyword}
                notFoundContent={
                  candidatesQuery.isLoading ? '加载中…' : candidatesQuery.isError ? '候选加载失败' : '没有匹配的在职员工'
                }
                options={(candidatesQuery.data?.items ?? []).map((item) => ({
                  value: item.employeeId,
                  label: `${item.name}（${item.employeeId}）`,
                }))}
              />
            </Form.Item>
          </Form>
        </Space>
      </Modal>
    </PageContainer>
  );
}
