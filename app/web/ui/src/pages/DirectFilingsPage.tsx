import { PlusOutlined } from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Empty, Form, Input, Modal, Pagination, Select, Space, Table, Tabs, Typography, message } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  directFilingsApi,
  type DirectFiling,
  type DirectFilingStatus,
} from '../api/reimbursement';
import { Access } from '../auth/Access';
import { PERM } from '../auth/permissions';
import { errorText, formatDate, formatMoney } from '../utils/format';
import LinkAction from '../components/LinkAction';
import Facts from '../components/Facts';
import { FilingStatusTag } from '../components/Chip';

const EMPTY_FORM = { purpose: '', costCenter: '' };

// 状态页签顺序按业务流转：草稿 → 待审批 → 已驳回 → 已认账 → 已结清 → 已作废
const STATUS_ORDER: readonly DirectFilingStatus[] = [
  'draft',
  'submitted',
  'rejected',
  'effective',
  'settled',
  'abandoned',
];

const STATUS_TEXT: Record<DirectFilingStatus, string> = {
  draft: '草稿',
  rejected: '已驳回',
  submitted: '待审批',
  effective: '已认账',
  settled: '已结清',
  abandoned: '已作废',
};

// 本人直报数量远小于一页上限：一次取回后在本地按状态筛选与分页，
// 状态计数不必再按状态各请求一次（列表端点不带状态条件）。
const LIST_SIZE = 100;
const PAGE_SIZE = 10;

// 直报填报列表（步骤 10，UC-02-03）：列表只呈现本人填报（REV-EXP-13）；
// 新建先落一份空草稿，再进入整页编辑器填写消费、票据与明细。
// 一次提交前不产生费用申请与往来账户；同一申请至多一张活动报销单，
// 已结清或已作废的填报可「再报一笔」在原申请上重建（V8、REV-EXP-55）。
export default function DirectFilingsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<'all' | DirectFilingStatus>('all');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [form] = Form.useForm<typeof EMPTY_FORM>();

  const filingsQuery = useQuery({
    queryKey: ['direct-filings', 'all'],
    queryFn: () => directFilingsApi.list({ page: 0, size: LIST_SIZE }),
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

  // 再报一笔：在同一已生效直报申请上重建报销草稿，事由与归属沿申请只读（V8、REV-EXP-55）
  const supplementMutation = useMutation({
    mutationFn: (applicationId: number) => directFilingsApi.createOnApplication(applicationId),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ['direct-filings'] });
      navigate(`/reimbursement/direct-filings/${created.id}`);
    },
    onError: (error) => message.error(errorText(error)),
  });

  const all = filingsQuery.data?.items ?? [];
  const total = filingsQuery.data?.total ?? 0;
  const filtered = filter === 'all' ? all : all.filter((item) => item.status === filter);
  const pageItems = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const counts = useMemo(() => {
    const result: Partial<Record<DirectFilingStatus, number>> = {};
    for (const item of all) {
      result[item.status] = (result[item.status] ?? 0) + 1;
    }
    return result;
  }, [all]);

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
          style={{ marginBottom: 16 }}
        />
      )}

      <Tabs
        className="filter-tabs"
        activeKey={filter}
        onChange={(key) => {
          setFilter(key as 'all' | DirectFilingStatus);
          setPage(1);
        }}
        items={[
          { key: 'all', label: <span>全部<span className="count">{all.length}</span></span> },
          ...STATUS_ORDER.map((status) => ({
            key: status,
            label: (
              <span>
                {STATUS_TEXT[status]}
                <span className="count">{counts[status] ?? 0}</span>
              </span>
            ),
          })),
        ]}
      />

      <div className="sheet is-tight" style={{ overflow: 'hidden' }}>
        <Table<DirectFiling>
          className="ledger"
          rowKey="id"
          loading={filingsQuery.isLoading}
          dataSource={pageItems}
          pagination={false}
          locale={{
            emptyText: (
              <Empty description={filter === 'all' ? '还没有直报填报' : '该状态下没有填报'}>
                {filter === 'all' && (
                  <Button type="primary" onClick={openCreate}>
                    新建直报填报
                  </Button>
                )}
              </Empty>
            ),
          }}
          expandable={{
            expandedRowRender: (record) => (
              <Facts
                items={[
                  { label: '费用归属', value: record.costCenterName ?? record.costCenter },
                  {
                    label: '收款账户',
                    value: record.receivingAccountNo
                      ? `${record.receivingAccountNo}（${record.receivingAccountName ?? '-'}）`
                      : '员工档案缺少收款账户',
                  },
                  { label: '提交时间', value: formatDate(record.submittedAt) },
                  { label: '生效时间', value: formatDate(record.effectiveAt) },
                  { label: '提交轮次', value: `第 ${record.roundNo} 轮` },
                  {
                    label: '费用申请',
                    value: record.sourceApplicationId != null ? `#${record.sourceApplicationId}` : '-',
                  },
                  record.rejectedAt
                    ? {
                        label: '最近驳回',
                        span: true,
                        value: (
                          <Typography.Text type="danger">
                            第 {record.roundNo} 轮驳回：{record.rejectReason ?? '-'}（{record.rejectedBy ?? '-'}，
                            {formatDate(record.rejectedAt)}）
                          </Typography.Text>
                        ),
                      }
                    : null,
                  record.abandonedAt
                    ? {
                        label: '作废',
                        span: true,
                        value: `${record.abandonReason ?? '未填写原因'}（${formatDate(record.abandonedAt)}）`,
                      }
                    : null,
                ]}
              />
            ),
          }}
          columns={[
            { title: '公务事由', dataIndex: 'purpose', ellipsis: true },
            {
              title: '费用归属',
              dataIndex: 'costCenterName',
              width: 200,
              ellipsis: true,
              render: (value: string | null, record) => value ?? record.costCenter,
            },
            {
              title: '报销合计',
              dataIndex: 'reimburseTotal',
              width: 150,
              align: 'right',
              render: (value: number | null, record) => (
                <span className="amount">{formatMoney(value, record.currency)}</span>
              ),
            },
            {
              title: '明细',
              dataIndex: 'lineCount',
              width: 76,
              align: 'center',
              render: (value: number) => `${value} 条`,
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 100,
              render: (status: DirectFilingStatus, record) => (
                <FilingStatusTag status={status} label={record.statusLabel} />
              ),
            },
            {
              title: '提交时间',
              dataIndex: 'submittedAt',
              width: 170,
              render: (value: string | null) => formatDate(value),
            },
            {
              title: '操作',
              width: 150,
              render: (_value, record) => (
                <Space size="middle">
                  <LinkAction onClick={() => navigate(`/reimbursement/direct-filings/${record.id}`)}>
                    {record.status === 'draft' || record.status === 'rejected' ? '编辑' : '查看'}
                  </LinkAction>
                  {record.sourceApplicationId != null
                    && (record.status === 'settled' || record.status === 'abandoned') && (
                      <LinkAction
                        onClick={() => supplementMutation.mutate(record.sourceApplicationId as number)}
                      >
                        再报一笔
                      </LinkAction>
                    )}
                </Space>
              ),
            },
          ]}
        />
        <div className="sheet-foot">
          <span>
            共 {filtered.length} 条{total > all.length ? `（仅列出最近 ${all.length} 条）` : ''}
          </span>
          <Pagination
            size="small"
            current={page}
            pageSize={PAGE_SIZE}
            total={filtered.length}
            showSizeChanger={false}
            hideOnSinglePage
            onChange={setPage}
          />
        </div>
      </div>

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
