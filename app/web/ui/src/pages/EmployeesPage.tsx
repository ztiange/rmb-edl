import { PlusOutlined } from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Empty, Form, Input, Modal, Popconfirm, Select, Space, Table, Tag, Typography, message } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../api/client';
import { employeesApi, type EmployeeItem, type EmployeeStatus } from '../api/organization';
import { Access } from '../auth/Access';
import { PERM } from '../auth/permissions';
import { errorText } from '../utils/format';
import LinkAction from '../components/LinkAction';

const STATUS_TAGS: Record<EmployeeStatus, { color: string; text: string }> = {
  onjob: { color: 'green', text: '在职' },
  resigned: { color: 'default', text: '离职' },
};

interface EmployeeFormValues {
  employeeId: string;
  name: string;
  accountNo?: string;
  accountName?: string;
}

// 建档后一次性交付的登录凭证：只活在本次弹窗，不落 storage、不进日志（REV-ORG-04）
interface IssuedCredential {
  employeeId: string;
  temporaryPassword: string;
  // 建档自动绑定是否成立（REV-ORG-07）；false 表示该员工已由其他账号代表（UC-11-01 V8）
  workflowIdentityBound: boolean;
}

interface SaveResult {
  updated: boolean;
  employeeId: string;
  temporaryPassword: string | null;
  workflowIdentityBound: boolean;
}

// 员工管理（UC-11-01 建档与档案维护、UC-11-02 离职）：
// 建档联动开通同工号登录账号并绑定该员工流程身份（REV-ORG-04、REV-ORG-07），
// 临时密码只在建档响应出现一次并当场展示；手工开通账号的绑定仍在「账号管理」办理（UC-12-02 流程 E）。
export default function EmployeesPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const [employeeId, setEmployeeId] = useState('');
  const [name, setName] = useState('');
  const [status, setStatus] = useState<EmployeeStatus | undefined>(undefined);
  const [editing, setEditing] = useState<EmployeeItem | null>(null);
  const [creating, setCreating] = useState(false);
  const [issuedCredential, setIssuedCredential] = useState<IssuedCredential | null>(null);
  const [form] = Form.useForm<EmployeeFormValues>();
  const modalOpen = creating || editing !== null;

  const employeesQuery = useQuery({
    queryKey: ['employees', page, size, employeeId, name, status],
    queryFn: () =>
      employeesApi.list({
        page,
        size,
        employeeId: employeeId || undefined,
        name: name || undefined,
        status,
      }),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['employees'] });

  const saveMutation = useMutation({
    mutationFn: async (values: EmployeeFormValues): Promise<SaveResult> => {
      const payload = {
        name: values.name.trim(),
        accountNo: values.accountNo?.trim(),
        accountName: values.accountName?.trim(),
      };
      if (editing) {
        const employee = await employeesApi.update(editing.employeeId, payload);
        return { updated: true, employeeId: employee.employeeId, temporaryPassword: null, workflowIdentityBound: false };
      }
      const created = await employeesApi.create(values.employeeId.trim(), payload);
      return {
        updated: false,
        employeeId: created.employee.employeeId,
        temporaryPassword: created.temporaryPassword,
        workflowIdentityBound: created.workflowIdentityBound,
      };
    },
    onSuccess: async (result) => {
      closeModal();
      await invalidate();
      if (result.updated) {
        message.success('档案已更新');
        return;
      }
      // 建档即开号并绑定流程身份：临时密码只在本次响应出现一次，当场弹窗交付，不用 toast / 日志
      setIssuedCredential({
        employeeId: result.employeeId,
        temporaryPassword: result.temporaryPassword ?? '',
        workflowIdentityBound: result.workflowIdentityBound,
      });
    },
    onError: (error) => {
      // 工号或同工号账号被占用都是工号栏位的冲突（UC-11-01 V1/V7）
      if (
        error instanceof ApiError &&
        (error.code === 'EMPLOYEE_ID_TAKEN' || error.code === 'ACCOUNT_ID_TAKEN')
      ) {
        form.setFields([{ name: 'employeeId', errors: [error.message] }]);
      } else if (error instanceof ApiError && error.code === 'BUSINESS_REJECTED') {
        message.error(error.message);
      } else {
        message.error(errorText(error));
      }
    },
  });

  const resignMutation = useMutation({
    mutationFn: (record: EmployeeItem) => employeesApi.resign(record.employeeId),
    onSuccess: async (data) => {
      await invalidate();
      message.success(
        data.terminatedAccounts > 0
          ? `已登记离职，同时终止 ${data.terminatedAccounts} 个绑定账号`
          : '已登记离职',
      );
    },
    onError: (error) => message.error(errorText(error)),
  });

  const openCreate = () => {
    setEditing(null);
    setCreating(true);
    form.setFieldsValue({ employeeId: '', name: '', accountNo: '', accountName: '' });
  };

  const openEdit = (record: EmployeeItem) => {
    setCreating(false);
    setEditing(record);
    form.setFieldsValue({
      employeeId: record.employeeId,
      name: record.name,
      accountNo: record.accountNo ?? '',
      accountName: record.accountName ?? '',
    });
  };

  const closeModal = () => {
    setCreating(false);
    setEditing(null);
    form.resetFields();
  };

  const submit = async () => {
    const values = await form.validateFields();
    saveMutation.mutate(values);
  };

  return (
    <PageContainer
      header={{
        title: '员工管理',
        subTitle: '建档即开通同工号登录账号并绑定流程身份；手工开通账号的绑定在「账号管理」办理',
        extra: [
          <Access key="create" permission={PERM.manageEmployee}>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              新建员工
            </Button>
          </Access>,
        ],
      }}
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <Alert
          type="info"
          showIcon
          message="开发环境种子 E1001/E1002 仅用于联调，生产环境不播种"
          closable
        />
        <Space wrap>
          <Input.Search
            allowClear
            placeholder="工号"
            style={{ width: 200 }}
            onSearch={(value) => {
              setEmployeeId(value.trim());
              setPage(0);
            }}
          />
          <Input.Search
            allowClear
            placeholder="姓名"
            style={{ width: 200 }}
            onSearch={(value) => {
              setName(value.trim());
              setPage(0);
            }}
          />
          <Select<EmployeeStatus | 'all'>
            value={status ?? 'all'}
            style={{ width: 140 }}
            options={[
              { value: 'all', label: '全部状态' },
              { value: 'onjob', label: '在职' },
              { value: 'resigned', label: '离职' },
            ]}
            onChange={(value) => {
              setStatus(value === 'all' ? undefined : value);
              setPage(0);
            }}
          />
        </Space>
        {employeesQuery.isError && (
          <Alert
            type="error"
            showIcon
            message={errorText(employeesQuery.error)}
            action={
              <Button size="small" onClick={() => employeesQuery.refetch()}>
                重试
              </Button>
            }
          />
        )}
        <Table<EmployeeItem>
          rowKey="employeeId"
          loading={employeesQuery.isLoading}
          dataSource={employeesQuery.data?.items ?? []}
          locale={{
            emptyText: employeeId || name || status ? (
              <Empty description="没有匹配的员工" />
            ) : (
              <Empty description="还没有员工档案">
                <Access permission={PERM.manageEmployee}>
                  <Button type="primary" onClick={openCreate}>
                    新建员工
                  </Button>
                </Access>
              </Empty>
            ),
          }}
          pagination={{
            current: page + 1,
            pageSize: size,
            total: employeesQuery.data?.total ?? 0,
            showSizeChanger: true,
            onChange: (nextPage, nextSize) => {
              setPage(nextPage - 1);
              setSize(nextSize);
            },
          }}
          columns={[
            { title: '工号', dataIndex: 'employeeId', width: 120 },
            { title: '姓名', dataIndex: 'name', width: 100 },
            {
              title: '收款账户',
              render: (_value, record) =>
                record.accountNo
                  ? `${record.accountNo}（${record.accountName}）`
                  : <Tag>未登记</Tag>,
            },
            {
              title: '费用归属',
              dataIndex: 'costCenters',
              // 只读回显：目录与员工可选范围都由外部成本中心系统提供（REV-ORG-05）
              render: (items: EmployeeItem['costCenters']) =>
                items.length === 0
                  ? <Tag>未授权</Tag>
                  : items.map((item) => (
                      <Tag key={item.code} title={item.code}>
                        {item.name}
                      </Tag>
                    )),
            },
            {
              title: '代表账号',
              dataIndex: 'boundAccountId',
              width: 120,
              render: (accountId: string | null) => accountId ?? <Tag>未绑定</Tag>,
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 90,
              render: (value: EmployeeStatus) => (
                <Tag color={STATUS_TAGS[value].color}>{STATUS_TAGS[value].text}</Tag>
              ),
            },
            {
              title: '操作',
              width: 140,
              render: (_value, record) => (
                <Space size={16}>
                  {/* 离职是终态：已离职档案只读，不提供注定被拒的入口（UC-11-01 V6） */}
                  {record.status === 'onjob' ? (
                    <>
                      <LinkAction onClick={() => openEdit(record)}>维护</LinkAction>
                      <Popconfirm
                        title={`登记 ${record.name}（${record.employeeId}）离职`}
                        description="同时终止该员工的绑定账号（终态，不可再启用）；在途借款与报销不因此阻塞"
                        okText="登记离职"
                        okButtonProps={{ danger: true }}
                        onConfirm={() => resignMutation.mutate(record)}
                      >
                        <LinkAction>离职</LinkAction>
                      </Popconfirm>
                    </>
                  ) : (
                    <span>已离职</span>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Space>

      <Modal
        title={editing ? `维护员工 ${editing.employeeId}` : '新建员工'}
        open={modalOpen}
        okText="保存"
        confirmLoading={saveMutation.isPending}
        // 保持表单挂载：打开维护弹窗时需预填当前档案值
        onOk={submit}
        onCancel={closeModal}
      >
        <Form form={form} layout="vertical" preserve={false}>
          <Form.Item
            name="employeeId"
            label="工号"
            extra={editing ? '工号终身占用，不可修改' : '建档后工号不可修改，并同时开通同工号登录账号'}
            rules={[{ required: true, message: '请输入工号' }]}
          >
            <Input autoFocus={!editing} disabled={editing !== null} maxLength={64} />
          </Form.Item>
          <Form.Item name="name" label="姓名" rules={[{ required: true, message: '请输入姓名' }]}>
            <Input maxLength={64} />
          </Form.Item>
          <Form.Item name="accountNo" label="收款账号" extra="可先建档后补录">
            <Input maxLength={64} placeholder="银行卡号" />
          </Form.Item>
          <Form.Item
            name="accountName"
            label="收款户名"
            extra="须与姓名一致"
            dependencies={['accountNo', 'name']}
            rules={[
              ({ getFieldValue }) => ({
                validator() {
                  const accountNo = (getFieldValue('accountNo') ?? '').trim();
                  const accountName = (getFieldValue('accountName') ?? '').trim();
                  if (!accountNo && !accountName) {
                    return Promise.resolve();
                  }
                  if (!accountNo || !accountName) {
                    return Promise.reject(new Error('收款账号与户名必须同时填写'));
                  }
                  if (accountName !== (getFieldValue('name') ?? '').trim()) {
                    return Promise.reject(new Error('收款户名须与姓名一致'));
                  }
                  return Promise.resolve();
                },
              }),
            ]}
          >
            <Input maxLength={64} placeholder="开户姓名" />
          </Form.Item>
          <Form.Item label="费用归属" extra="由外部成本中心系统维护，本系统只读（REV-ORG-05）">
            {editing && editing.costCenters.length > 0 ? (
              editing.costCenters.map((item) => (
                <Tag key={item.code} title={item.code}>
                  {item.name}
                </Tag>
              ))
            ) : (
              <Typography.Text type="secondary">
                {editing ? '上游系统未授权任何成本中心' : '建档后由外部系统授权'}
              </Typography.Text>
            )}
          </Form.Item>
        </Form>
      </Modal>

      {/* 一次性凭证（REV-ORG-04）：不可按 Esc / 点遮罩关闭，避免顺手关掉而永久丢失 */}
      <Modal
        title="员工已建档，登录账号已开通"
        open={issuedCredential !== null}
        okText="我已记录"
        closable={false}
        maskClosable={false}
        keyboard={false}
        cancelButtonProps={{ style: { display: 'none' } }}
        onOk={() => setIssuedCredential(null)}
      >
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Alert
            type="warning"
            showIcon
            message="临时密码仅显示这一次"
            description="关闭后无法再次查看，也不会写入日志；遗失只能由账号管理员在「账号管理」重置。"
          />
          <div>
            登录账号：<Typography.Text strong>{issuedCredential?.employeeId}</Typography.Text>
          </div>
          <div>
            临时密码：
            <Typography.Text strong copyable={{ text: issuedCredential?.temporaryPassword }}>
              {issuedCredential?.temporaryPassword}
            </Typography.Text>
          </div>
          <div>
            流程身份：
            {issuedCredential?.workflowIdentityBound ? (
              <Tag color="green">已绑定该员工</Tag>
            ) : (
              <Tag color="orange">未绑定</Tag>
            )}
          </div>
          <Typography.Text type="secondary">
            {issuedCredential?.workflowIdentityBound
              ? '首次登录须修改密码；该账号登录后即可作为本员工参与流程。'
              : '该员工的流程身份已由其他账号代表，本次未自动绑定；需换绑时联系账号管理员。'}
          </Typography.Text>
        </Space>
      </Modal>
    </PageContainer>
  );
}
