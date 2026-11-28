import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Empty, Modal, Popconfirm, Space, Table, Tabs, Tag, Typography, message } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from "react-router-dom";
import {
  fundConfirmationApi,
  pendingArrangementsApi,
  type CandidateStatementItem,
  type MatchItem,
  type PendingArrangementItem,
  type PendingMatchArrangementItem,
} from '../api/fundexecution';
import { Access } from '../auth/Access';
import { PERM } from '../auth/permissions';
import { errorText, formatDate, formatMoney } from '../utils/format';

// 资金来源：先按业务类型（备用金 / 报销单）区分，事由作为次要文本，避免补付与放款混列时难以分辨。
function renderSource(typeLabel: string | null, description: string | null) {
  return (
    <Space direction="vertical" size={0}>
      {typeLabel && <Tag color="geekblue">{typeLabel}</Tag>}
      <Typography.Text type="secondary" ellipsis style={{ maxWidth: 320 }}>
        {description ?? '-'}
      </Typography.Text>
    </Space>
  );
}

// 资金办理与执行确认（步骤 7，UC-01-01 步骤 7–10、UC-13-02 主流程 / V1 / V5 / V7）：
// 待办理 → 声明「已办理」进入待匹配 → 自动匹配优先、失败转人工 → 已匹配可解除（权限 + 未被收付登记使用）。
export default function PendingArrangementsPage() {
  const queryClient = useQueryClient();
  // tab 由 URL 决定：待办卡片按「待办理 / 待匹配」直接跳到对应页签，切页签同步地址便于回退与分享
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const activeTab =
    requestedTab === "pending-match" || requestedTab === "matched"
      ? requestedTab
      : "pending";
  const [declareTarget, setDeclareTarget] =
    useState<PendingArrangementItem | null>(null);
  const [matchTarget, setMatchTarget] =
    useState<PendingMatchArrangementItem | null>(null);
  const [selectedStatementIds, setSelectedStatementIds] = useState<number[]>(
    [],
  );
  const [matchError, setMatchError] = useState<string | null>(null);

  const pendingQuery = useQuery({
    queryKey: ["pending-arrangements"],
    queryFn: () => pendingArrangementsApi.list(),
  });
  const pendingMatchQuery = useQuery({
    queryKey: ["pending-match-arrangements"],
    queryFn: () => fundConfirmationApi.pendingMatch(),
  });
  const activeMatchesQuery = useQuery({
    queryKey: ["active-matches"],
    queryFn: () => fundConfirmationApi.activeMatches(),
  });
  const candidatesQuery = useQuery({
    queryKey: ["match-candidates", matchTarget?.id],
    queryFn: () => fundConfirmationApi.candidates(matchTarget!.id),
    enabled: matchTarget !== null,
  });

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["pending-arrangements"] }),
      queryClient.invalidateQueries({
        queryKey: ["pending-match-arrangements"],
      }),
      queryClient.invalidateQueries({ queryKey: ["active-matches"] }),
      queryClient.invalidateQueries({ queryKey: ["advance-applications"] }),
    ]);
  };

  const declareMutation = useMutation({
    mutationFn: (id: number) => fundConfirmationApi.declare(id),
    onSuccess: async () => {
      message.success("已登记办理声明，安排进入待匹配列表");
      setDeclareTarget(null);
      await refreshAll();
    },
    onError: (error) => message.error(errorText(error)),
  });

  const autoMatchMutation = useMutation({
    mutationFn: (arrangementId: number) =>
      fundConfirmationApi.autoMatch(arrangementId),
    onSuccess: async (match) => {
      message.success(
        `自动匹配成立，净额 ${formatMoney(match.netAmount, match.currency)}`,
      );
      closeMatchDialog();
      await refreshAll();
    },
    onError: (error) => {
      setMatchError(`${errorText(error)}；可改由人工选择流水`);
    },
  });

  const manualMatchMutation = useMutation({
    mutationFn: (payload: { arrangementId: number; statementIds: number[] }) =>
      fundConfirmationApi.manualMatch(
        payload.arrangementId,
        payload.statementIds,
      ),
    onSuccess: async (match) => {
      message.success(
        `匹配成立，净额 ${formatMoney(match.netAmount, match.currency)}`,
      );
      closeMatchDialog();
      await refreshAll();
    },
    onError: (error) => setMatchError(errorText(error)),
  });

  const releaseMutation = useMutation({
    mutationFn: (id: number) => fundConfirmationApi.release(id),
    onSuccess: async () => {
      message.success("匹配已解除，安排恢复待匹配");
      await refreshAll();
    },
    onError: (error) => message.error(errorText(error)),
  });

  const openMatchDialog = (item: PendingMatchArrangementItem) => {
    setMatchTarget(item);
    setSelectedStatementIds([]);
    setMatchError(null);
  };

  const closeMatchDialog = () => {
    setMatchTarget(null);
    setSelectedStatementIds([]);
    setMatchError(null);
  };

  return (
    <PageContainer
      header={{
        title: "资金办理与执行确认",
        subTitle:
          "出纳声明「已办理」后以银行流水确认，匹配成立后系统登记备用金放款",
      }}
    >
      <Tabs
        activeKey={activeTab}
        onChange={(key) =>
          setSearchParams(key === "pending" ? {} : { tab: key }, {
            replace: true,
          })
        }
        items={[
          {
            key: "pending",
            label: "待办理",
            children: (
              <Space direction="vertical" size={16} style={{ width: "100%" }}>
                <Alert
                  type="info"
                  showIcon
                  message="网银办理完成后，对安排声明「已办理」；凭证信息以银行流水为准"
                />
                {pendingQuery.isError && (
                  <Alert
                    type="error"
                    showIcon
                    message={errorText(pendingQuery.error)}
                    action={
                      <Button
                        size="small"
                        onClick={() => pendingQuery.refetch()}
                      >
                        重试
                      </Button>
                    }
                  />
                )}
                <Table<PendingArrangementItem>
                  rowKey="id"
                  loading={pendingQuery.isLoading}
                  dataSource={pendingQuery.data?.items ?? []}
                  locale={{
                    emptyText: <Empty description="当前没有待办理的放款安排" />,
                  }}
                  pagination={false}
                  scroll={{ x: "max-content" }}
                  columns={[
                    {
                      title: "资金来源",
                      key: "source",
                      width: 360,
                      render: (_: unknown, record) =>
                        renderSource(
                          record.sourceTypeLabel,
                          record.sourceDescription,
                        ),
                    },
                    {
                      title: "资金方向",
                      dataIndex: "fundDirectionLabel",
                      width: 180,
                      render: (value: string | null) =>
                        value ? <Tag color="blue">{value}</Tag> : "-",
                    },
                    {
                      title: "收款账户",
                      dataIndex: "counterpartyAccount",
                      width: 200,
                      render: (value: string | null) => value ?? "-",
                    },
                    {
                      title: "安排金额",
                      dataIndex: "amount",
                      width: 160,
                      align: "right",
                      render: (value: number | null, record) =>
                        formatMoney(value, record.currency),
                    },
                    {
                      title: "形成时间",
                      dataIndex: "matchingDate",
                      width: 180,
                      render: (value: string | null) => formatDate(value),
                    },
                    {
                      title: "操作",
                      key: "actions",
                      width: 120,
                      fixed: "right",
                      render: (_: unknown, record) => (
                        <Button
                          type="link"
                          size="small"
                          onClick={() => setDeclareTarget(record)}
                        >
                          声明已办理
                        </Button>
                      ),
                    },
                  ]}
                />
              </Space>
            ),
          },
          {
            key: "pending-match",
            label: "待匹配",
            children: (
              <Space direction="vertical" size={16} style={{ width: "100%" }}>
                <Alert
                  type="info"
                  showIcon
                  message="从已入库流水中确认声明属实：自动匹配优先，不能成立时人工选择；匹配净额须等于安排金额"
                />
                {pendingMatchQuery.isError && (
                  <Alert
                    type="error"
                    showIcon
                    message={errorText(pendingMatchQuery.error)}
                    action={
                      <Button
                        size="small"
                        onClick={() => pendingMatchQuery.refetch()}
                      >
                        重试
                      </Button>
                    }
                  />
                )}
                <Table<PendingMatchArrangementItem>
                  rowKey="id"
                  loading={pendingMatchQuery.isLoading}
                  dataSource={pendingMatchQuery.data?.items ?? []}
                  locale={{
                    emptyText: <Empty description="当前没有待匹配的资金安排" />,
                  }}
                  pagination={false}
                  scroll={{ x: "max-content" }}
                  columns={[
                    {
                      title: "资金来源",
                      key: "source",
                      width: 360,
                      render: (_: unknown, record) =>
                        renderSource(
                          record.sourceTypeLabel,
                          record.sourceDescription,
                        ),
                    },
                    {
                      title: "资金方向",
                      dataIndex: "fundDirectionLabel",
                      width: 180,
                      render: (value: string | null) =>
                        value ? <Tag color="blue">{value}</Tag> : "-",
                    },
                    {
                      title: "对方账户",
                      dataIndex: "counterpartyAccount",
                      width: 200,
                      render: (value: string | null) => value ?? "-",
                    },
                    {
                      title: "安排金额",
                      dataIndex: "amount",
                      width: 160,
                      align: "right",
                      render: (value: number | null, record) =>
                        formatMoney(value, record.currency),
                    },
                    {
                      title: "声明",
                      key: "declaration",
                      width: 220,
                      render: (_: unknown, record) => (
                        <Typography.Text type="secondary">
                          {record.declaredBy ?? "-"} ·{" "}
                          {formatDate(record.declaredAt)}
                        </Typography.Text>
                      ),
                    },
                    {
                      title: "操作",
                      key: "actions",
                      width: 100,
                      fixed: "right",
                      render: (_: unknown, record) => (
                        <Button
                          type="link"
                          size="small"
                          onClick={() => openMatchDialog(record)}
                        >
                          匹配
                        </Button>
                      ),
                    },
                  ]}
                />
              </Space>
            ),
          },
          {
            key: "matched",
            label: "已匹配",
            children: (
              <Space direction="vertical" size={16} style={{ width: "100%" }}>
                <Alert
                  type="info"
                  showIcon
                  message="匹配已用于放款、退款或补付登记后不得解除；未使用的匹配可整组解除并恢复待匹配"
                />
                {activeMatchesQuery.isError && (
                  <Alert
                    type="error"
                    showIcon
                    message={errorText(activeMatchesQuery.error)}
                    action={
                      <Button
                        size="small"
                        onClick={() => activeMatchesQuery.refetch()}
                      >
                        重试
                      </Button>
                    }
                  />
                )}
                <Table<MatchItem>
                  rowKey="id"
                  loading={activeMatchesQuery.isLoading}
                  dataSource={activeMatchesQuery.data?.items ?? []}
                  locale={{
                    emptyText: <Empty description="当前没有有效的匹配组" />,
                  }}
                  pagination={false}
                  scroll={{ x: "max-content" }}
                  columns={[
                    {
                      title: "资金来源",
                      key: "source",
                      width: 360,
                      render: (_: unknown, record) =>
                        renderSource(
                          record.sourceTypeLabel,
                          record.sourceDescription,
                        ),
                    },
                    {
                      title: "资金方向",
                      dataIndex: "fundDirectionLabel",
                      width: 180,
                      render: (value: string | null) =>
                        value ? <Tag color="blue">{value}</Tag> : "-",
                    },
                    {
                      title: "对方账户",
                      dataIndex: "counterpartyAccount",
                      width: 200,
                      render: (value: string | null) => value ?? "-",
                    },
                    {
                      title: "安排金额",
                      dataIndex: "arrangementAmount",
                      width: 150,
                      align: "right",
                      render: (value: number | null, record) =>
                        formatMoney(value, record.currency),
                    },
                    {
                      title: "匹配净额",
                      dataIndex: "netAmount",
                      width: 150,
                      align: "right",
                      render: (value: number | null, record) =>
                        formatMoney(value, record.currency),
                    },
                    {
                      title: "流水",
                      key: "statements",
                      width: 260,
                      render: (_: unknown, record) => (
                        <Space direction="vertical" size={0}>
                          {record.statements.map((statement) => (
                            <Typography.Text
                              key={statement.id}
                              type="secondary"
                              style={{ fontSize: 12 }}
                            >
                              {statement.bankRef} ·{" "}
                              {formatMoney(
                                statement.amount,
                                statement.currency,
                              )}{" "}
                              · {statement.fundDirectionLabel}
                            </Typography.Text>
                          ))}
                        </Space>
                      ),
                    },
                    {
                      title: "确认",
                      key: "matched",
                      width: 220,
                      render: (_: unknown, record) => (
                        <Typography.Text type="secondary">
                          {record.matchedBy ?? "-"} ·{" "}
                          {formatDate(record.matchedAt)}
                        </Typography.Text>
                      ),
                    },
                    {
                      title: "操作",
                      key: "actions",
                      width: 120,
                      fixed: "right",
                      render: (_: unknown, record) => (
                        <Access permission={PERM.releaseMatch}>
                          <Popconfirm
                            title="解除匹配"
                            description="整组解除后安排恢复待匹配，需重新匹配；已用于收付登记的匹配会被拒绝"
                            okText="解除"
                            cancelText="取消"
                            onConfirm={() => releaseMutation.mutate(record.id)}
                          >
                            <Button
                              type="link"
                              size="small"
                              danger
                              loading={releaseMutation.isPending}
                            >
                              解除匹配
                            </Button>
                          </Popconfirm>
                        </Access>
                      ),
                    },
                  ]}
                />
              </Space>
            ),
          },
        ]}
      />

      <Modal
        title="声明已办理"
        open={declareTarget !== null}
        okText="确认声明"
        cancelText="取消"
        confirmLoading={declareMutation.isPending}
        onCancel={() => {
          setDeclareTarget(null);
        }}
        onOk={() => {
          if (declareTarget) {
            declareMutation.mutate(declareTarget.id);
          }
        }}
      >
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Typography.Text>
            {declareTarget?.sourceDescription ?? "-"} ·{" "}
            {formatMoney(
              declareTarget?.amount ?? null,
              declareTarget?.currency ?? null,
            )}
          </Typography.Text>
          <Typography.Text type="secondary">
            声明只登记办理事实与声明人、时间；凭证信息以银行流水为准，无需手输凭证号。
          </Typography.Text>
        </Space>
      </Modal>

      <Modal
        title="执行确认"
        width={860}
        open={matchTarget !== null}
        okText="人工匹配"
        cancelText="关闭"
        confirmLoading={manualMatchMutation.isPending}
        okButtonProps={{ disabled: selectedStatementIds.length === 0 }}
        onCancel={closeMatchDialog}
        onOk={() => {
          if (matchTarget) {
            manualMatchMutation.mutate({
              arrangementId: matchTarget.id,
              statementIds: selectedStatementIds,
            });
          }
        }}
        footer={(_, { OkBtn, CancelBtn }) => (
          <Space>
            <Button
              type="primary"
              loading={autoMatchMutation.isPending}
              onClick={() => {
                if (matchTarget) {
                  setMatchError(null);
                  autoMatchMutation.mutate(matchTarget.id);
                }
              }}
            >
              自动匹配
            </Button>
            <OkBtn />
            <CancelBtn />
          </Space>
        )}
      >
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Typography.Text>
            {matchTarget?.sourceDescription ?? "-"} ·{" "}
            {matchTarget?.fundDirectionLabel ?? "-"} ·{" "}
            {formatMoney(
              matchTarget?.amount ?? null,
              matchTarget?.currency ?? null,
            )}{" "}
            · 对方账户 {matchTarget?.counterpartyAccount ?? "-"}
          </Typography.Text>
          <Typography.Text type="secondary">
            净额＝同方向流水合计－反方向流水合计，须等于安排金额；流水按原金额全额计入
          </Typography.Text>
          {matchError && <Alert type="error" showIcon message={matchError} />}
          {candidatesQuery.isError && (
            <Alert
              type="error"
              showIcon
              message={errorText(candidatesQuery.error)}
              action={
                <Button size="small" onClick={() => candidatesQuery.refetch()}>
                  重试
                </Button>
              }
            />
          )}
          <Table<CandidateStatementItem>
            rowKey="id"
            size="small"
            loading={candidatesQuery.isLoading}
            dataSource={candidatesQuery.data?.items ?? []}
            locale={{
              emptyText: (
                <Empty description="没有同对方账号、同基准日期的可用流水" />
              ),
            }}
            pagination={false}
            rowSelection={{
              selectedRowKeys: selectedStatementIds,
              onChange: (keys) => setSelectedStatementIds(keys as number[]),
            }}
            columns={[
              { title: "流水号", dataIndex: "bankRef", width: 160 },
              {
                title: "交易日期",
                dataIndex: "occurredAt",
                width: 170,
                render: (value: string) => formatDate(value),
              },
              {
                title: "方向",
                dataIndex: "fundDirectionLabel",
                width: 170,
                render: (value: string | null) => value ?? "-",
              },
              {
                title: "金额",
                dataIndex: "amount",
                width: 130,
                align: "right",
                render: (value: number | null, record) =>
                  formatMoney(value, record.currency),
              },
              {
                title: "对方户名",
                dataIndex: "counterpartyName",
                ellipsis: true,
                render: (value: string | null) => value ?? "-",
              },
            ]}
          />
        </Space>
      </Modal>
    </PageContainer>
  );
}
