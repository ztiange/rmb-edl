import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Descriptions, Empty, Modal, Space, Table, Tag, message } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import {
  advanceSettlementsApi,
  type AdvanceSettlementItem,
  type RefundStatus,
  type SettlementDirection,
} from '../api/authorder';
import { errorText, formatDate, formatMoney } from '../utils/format';
import LinkAction from '../components/LinkAction';

function formatSignedMoney(value: number | null, currency?: string | null): string {
  if (value === null || value === undefined) {
    return '-';
  }
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatMoney(value, currency)}`;
}

function directionColor(direction: SettlementDirection): string {
  switch (direction) {
    case 'refund':
      return 'gold';
    case 'supplement':
      return 'blue';
    default:
      return 'green';
  }
}

function refundColor(status: RefundStatus | null): string {
  switch (status) {
    case 'matched':
      return 'green';
    case 'declared':
      return 'blue';
    default:
      return 'gold';
  }
}

// 备用金结清（步骤 12，UC-01-03 主流程与 V1、V2、V3）：
// 按实际往来余额分流：员工欠公司由本人或财务发起退款，退款须本人执行确认后由出纳匹配到账；
// 公司欠员工等待报销认账转入的补付，补付出纳执行确认后即登记结清；零余额由认账流程直接平账。本页不提供补付发起。
export default function AdvanceSettlementsPage() {
  const queryClient = useQueryClient();
  const [refundTarget, setRefundTarget] = useState<AdvanceSettlementItem | null>(null);
  const [declareTarget, setDeclareTarget] = useState<AdvanceSettlementItem | null>(null);

  const settlementsQuery = useQuery({
    queryKey: ['advance-settlements'],
    queryFn: () => advanceSettlementsApi.list(),
  });

  const optionsQuery = useQuery({
    queryKey: ['advance-settlement-options'],
    queryFn: () => advanceSettlementsApi.options(),
    enabled: refundTarget !== null || declareTarget !== null,
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['advance-settlements'] });
  };

  const initiateMutation = useMutation({
    mutationFn: (id: number) => advanceSettlementsApi.initiateRefund(id),
    onSuccess: async () => {
      setRefundTarget(null);
      await refresh();
      message.success('已形成退款安排，请办理网银退款后在本页声明「已办理」');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const declareMutation = useMutation({
    mutationFn: (id: number) => advanceSettlementsApi.declare(id),
    onSuccess: async () => {
      setDeclareTarget(null);
      await refresh();
      message.success('已执行确认，退款安排进入待匹配，等待出纳核对到账');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const openDeclare = (record: AdvanceSettlementItem) => {
    setDeclareTarget(record);
  };

  return (
    <PageContainer
      header={{
        title: '备用金结清',
        subTitle: '按实际往来余额办理退款、认账后差额补付与零余额平账',
      }}
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        <Alert
          type="info"
          showIcon
          message="余额方向决定入口"
          description="余额为正表示员工仍欠公司，可发起退款结清（无需已提交报销单）；余额为负表示公司欠员工，由报销认账后形成补付安排，指定出纳办理；余额为零由认账流程直接平账。"
        />
        {settlementsQuery.isError && (
          <Alert
            type="error"
            showIcon
            message={errorText(settlementsQuery.error)}
            action={
              <Button size="small" onClick={() => settlementsQuery.refetch()}>
                重试
              </Button>
            }
          />
        )}
        <Table<AdvanceSettlementItem>
          rowKey="applicationId"
          loading={settlementsQuery.isLoading}
          dataSource={settlementsQuery.data?.items ?? []}
          locale={{ emptyText: <Empty description="当前没有已放款的备用金借款" /> }}
          pagination={false}
          // 固定列总宽超过窄视口时表内横向滚动，操作列固定在右侧保持可点
          scroll={{ x: 'max-content' }}
          columns={[
            {
              title: '借款员工',
              dataIndex: 'applicantName',
              width: 190,
              render: (_value, record) => (
                <Space direction="vertical" size={0}>
                  <Space size={6}>
                    <span>{record.applicantName ?? '-'}</span>
                    {record.owner && <Tag color="geekblue">本人</Tag>}
                  </Space>
                  <span style={{ color: 'rgba(0, 0, 0, 0.45)', fontSize: 12 }}>
                    {record.applicantEmployeeId ?? '-'}
                  </span>
                </Space>
              ),
            },
            { title: '公务事由', dataIndex: 'purpose', ellipsis: true, render: (value: string | null) => value ?? '-' },
            { title: '费用归属', dataIndex: 'costCenterName', width: 180, render: (value: string | null) => value ?? '-' },
            {
              title: '申请金额',
              dataIndex: 'amount',
              width: 150,
              align: 'right',
              render: (value: number | null, record) => formatMoney(value, record.currency),
            },
            {
              title: '往来余额',
              dataIndex: 'balance',
              width: 170,
              align: 'right',
              render: (value: number | null, record) => (
                <span style={{ color: value && value !== 0 ? '#cf1322' : undefined }}>
                  {formatSignedMoney(value, record.currency)}
                </span>
              ),
            },
            {
              title: '方向',
              dataIndex: 'directionLabel',
              width: 160,
              render: (value: string, record) => (
                <Tag color={directionColor(record.direction)}>{value}</Tag>
              ),
            },
            {
              title: '借款状态',
              dataIndex: 'statusLabel',
              width: 120,
              render: (value: string, record) => (
                <Tag color={record.status === 'settled' ? 'green' : 'blue'}>{value}</Tag>
              ),
            },
            {
              title: '退款 / 补付安排',
              width: 260,
              render: (_value, record) => {
                if (record.refundArrangementId !== null && record.refundStatus) {
                  return (
                    <Space direction="vertical" size={0}>
                      <Space size={6}>
                        <Tag color={refundColor(record.refundStatus)}>{record.refundStatusLabel}</Tag>
                        <span>{formatMoney(record.refundAmount, record.currency)}</span>
                      </Space>
                      {record.refundStatus === 'declared' && (
                        <span style={{ color: 'rgba(0, 0, 0, 0.45)', fontSize: 12 }}>
                          {record.refundDeclaredBy ?? '-'} 于 {formatDate(record.refundDeclaredAt)} 声明
                        </span>
                      )}
                    </Space>
                  );
                }
                if (record.supplementArrangementId !== null && record.supplementStatus) {
                  return (
                    <Space size={6}>
                      <Tag color={refundColor(record.supplementStatus)}>补付 {record.supplementStatusLabel}</Tag>
                      <span>{formatMoney(record.supplementAmount, record.currency)}</span>
                    </Space>
                  );
                }
                if (record.direction === 'square') {
                  return <span style={{ color: 'rgba(0, 0, 0, 0.45)' }}>无收付</span>;
                }
                return <span style={{ color: 'rgba(0, 0, 0, 0.45)' }}>{record.owner ? '尚未发起' : '等待本人发起'}</span>;
              },
            },
            {
              title: '操作',
              width: 170,
              fixed: 'right',
              render: (_value, record) => {
                const actions: ReactNode[] = [];
                if (record.canInitiateRefund) {
                  actions.push(<LinkAction key="refund" onClick={() => setRefundTarget(record)}>发起退款结清</LinkAction>);
                }
                if (record.canDeclareRefund) {
                  actions.push(<LinkAction key="declare" onClick={() => openDeclare(record)}>声明已办理</LinkAction>);
                }
                if (actions.length === 0) {
                  if (record.refundStatus === 'declared') {
                    return <span style={{ color: 'rgba(0, 0, 0, 0.45)' }}>待出纳匹配</span>;
                  }
                  if (record.direction === 'supplement') {
                    return <span style={{ color: 'rgba(0, 0, 0, 0.45)' }}>待出纳补付</span>;
                  }
                  return <span style={{ color: 'rgba(0, 0, 0, 0.45)' }}>-</span>;
                }
                return <Space size={16}>{actions}</Space>;
              },
            },
          ]}
        />
      </Space>

      <Modal
        title="发起退款结清"
        open={refundTarget !== null}
        okText="发起退款结清"
        confirmLoading={initiateMutation.isPending}
        destroyOnHidden
        onOk={() => refundTarget && initiateMutation.mutate(refundTarget.applicationId)}
        onCancel={() => setRefundTarget(null)}
      >
        {refundTarget && (
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Descriptions column={1} size="small" bordered>
              <Descriptions.Item label="借款员工">
                {refundTarget.applicantName ?? '-'}（{refundTarget.applicantEmployeeId ?? '-'}）
              </Descriptions.Item>
              <Descriptions.Item label="公务事由">{refundTarget.purpose ?? '-'}</Descriptions.Item>
              <Descriptions.Item label="退款金额">
                {formatMoney(refundTarget.balance, refundTarget.currency)}
              </Descriptions.Item>
              <Descriptions.Item label="收款公司">
                {optionsQuery.data?.companyName ?? '-'}
              </Descriptions.Item>
              <Descriptions.Item label="公司账号">
                {optionsQuery.data?.companyAccountNo ?? '-'}
              </Descriptions.Item>
            </Descriptions>
            {!refundTarget.owner && (
              <Alert
                type="warning"
                showIcon
                message="财务代发起不改变借款对象：退款仍须借款员工本人办理并声明「已办理」。"
              />
            )}
            <Alert
              type="info"
              showIcon
              message={optionsQuery.data?.note ?? '请在网银向公司账户转入欠款，附言注明姓名与备用金事由'}
            />
          </Space>
        )}
      </Modal>

      <Modal
        title="声明退款已办理"
        open={declareTarget !== null}
        okText="声明已办理"
        confirmLoading={declareMutation.isPending}
        destroyOnHidden
        onOk={() => {
          if (declareTarget) {
            declareMutation.mutate(declareTarget.applicationId);
          }
        }}
        onCancel={() => {
          setDeclareTarget(null);
        }}
      >
        {declareTarget && (
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Descriptions column={1} size="small" bordered>
              <Descriptions.Item label="借款员工">
                {declareTarget.applicantName ?? '-'}（{declareTarget.applicantEmployeeId ?? '-'}）
              </Descriptions.Item>
              <Descriptions.Item label="退款金额">
                {formatMoney(declareTarget.refundAmount, declareTarget.currency)}
              </Descriptions.Item>
              <Descriptions.Item label="收款公司">
                {optionsQuery.data?.companyName ?? '-'}
              </Descriptions.Item>
              <Descriptions.Item label="公司账号">
                {optionsQuery.data?.companyAccountNo ?? '-'}
              </Descriptions.Item>
            </Descriptions>
            <Alert
              type="info"
              showIcon
              message="执行确认后安排进入待匹配：出纳按银行流水核对到账后，系统登记退款、冲减欠款并经济结清。凭证信息以银行流水为准，无需手输凭证号。"
            />
          </Space>
        )}
      </Modal>
    </PageContainer>
  );
}
