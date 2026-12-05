import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Drawer,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Space,
  Table,
  Typography,
  message,
} from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  advanceApprovalsApi,
  advanceSettlementsApi,
  type AdvanceApplicationItem,
  type AdvanceSettlementItem,
  type PendingApprovalItem,
  type TaskAction,
} from '../api/authorder';
import {
  fundConfirmationApi,
  type ArrangementItem,
  type CandidateStatementItem,
} from '../api/fundexecution';
import {
  advanceFilingsApi,
  reimbursementApprovalsApi,
  type DirectFiling,
  type PendingFilingApproval,
} from '../api/reimbursement';
import { tasksApi, type TaskDetail } from '../api/tasks';
import { useAuth } from '../auth/AuthContext';
import { PERM } from '../auth/permissions';
import FilingDetailDrawer from './FilingDetailDrawer';
import Facts from './Facts';
import { Chip } from './Chip';
import { errorText, formatDate, formatElapsed, formatMoney } from '../utils/format';

// 任务类型标签：未知类型原样显示，新任务类型不必改这里也能在清单里看见
export const TASK_TYPE_LABEL: Record<string, string> = {
  advanceApproval: '备用金申请审批',
  reimbursementApproval: '报销审批',
  advanceDraft: '备用金申请草稿',
  advanceRevision: '备用金申请修订',
  advanceBalance: '备用金余额',
  advanceRefund: '备用金退款',
  filingDraft: '报销填报草稿',
  filingRevision: '报销填报修订',
  arrangementPending: '资金办理',
  arrangementMatching: '资金匹配',
};

export function taskTypeLabel(taskType: string): string {
  return TASK_TYPE_LABEL[taskType] ?? taskType;
}

// 申领标签页、工作台清单与详情共用同一色板：流程任务偏蓝、业务任务偏墨绿
export function taskSourceTone(sourceKind: string): 'brand' | 'info' {
  return sourceKind === 'process' ? 'info' : 'brand';
}

type ApprovalKind = 'advance' | 'reimbursement';

const SUBJECT: Record<ApprovalKind, string> = {
  advance: '备用金申请审批',
  reimbursement: '报销审批',
};

// 破坏性/跨主体后果放在动作旁（UI 纪律 §2.4）：批准与驳回的业务影响按流程类型呈现
const CONSEQUENCE: Record<ApprovalKind, Record<string, string>> = {
  advance: {
    approve: '批准按原申请金额全额通过，申请随即生效并形成放款安排，转入出纳待办理',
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

// 任务详情与办理内容：清单只给任务壳，业务是什么、能办什么都在这里按 taskId 取。
// 桌面端内嵌在待办工作台右侧，窄屏由 TaskDetailDrawer 包一层抽屉。
// 办理仍走各业务端点（服务端按权限与状态门禁），这里只负责呈现与发起。
export function TaskWorkbench(props: { taskId: number; onDone: () => void }) {
  const { taskId, onDone } = props;
  const { can } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [form] = Form.useForm<{ comment: string }>();
  const [decision, setDecision] = useState<{
    kind: ApprovalKind;
    objectId: number;
    action: TaskAction;
  } | null>(null);
  const [filingApprovalId, setFilingApprovalId] = useState<number | null>(null);
  const [matchArrangementId, setMatchArrangementId] = useState<number | null>(null);
  const [selectedStatementIds, setSelectedStatementIds] = useState<number[]>([]);
  const [matchError, setMatchError] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ['task-detail', taskId],
    queryFn: () => tasksApi.detail(taskId),
  });
  const detail = detailQuery.data;

  // 退款任务的收款指引：公司抬头与收款账号来自结清页的前置事实
  const settlementOptionsQuery = useQuery({
    queryKey: ['advance-settlement-options'],
    queryFn: () => advanceSettlementsApi.options(),
    enabled: detail?.objectType === 'advanceSettlement',
  });

  const candidatesQuery = useQuery({
    queryKey: ['match-candidates', matchArrangementId],
    queryFn: () => fundConfirmationApi.candidates(matchArrangementId as number),
    enabled: matchArrangementId !== null,
  });

  // 办理后任务可能结束、也可能衍生新任务：任务清单与相关业务列表都要重取。
  // 当前任务详情不重取：办理成功即任务结束，重取只会得到 404（见 finish）
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['tasks'] }),
      queryClient.invalidateQueries({ queryKey: ['active-matches'] }),
      queryClient.invalidateQueries({ queryKey: ['advance-applications'] }),
    ]);
  };

  // 这里发起的办理都会让当前任务结束：先收起详情再刷新清单
  const finish = async (notice: string) => {
    message.success(notice);
    onDone();
    await refresh();
  };

  const decideMutation = useMutation({
    mutationFn: ({ kind, objectId, action, comment }: {
      kind: ApprovalKind;
      objectId: number;
      action: string;
      comment: string;
    }) => {
      if (kind === 'advance') {
        return action === 'approve'
          ? advanceApprovalsApi.approve(objectId, comment)
          : advanceApprovalsApi.reject(objectId, comment);
      }
      return action === 'approve'
        ? reimbursementApprovalsApi.approve(objectId, comment)
        : reimbursementApprovalsApi.reject(objectId, comment);
    },
    onSuccess: async (_data, vars) => {
      setDecision(null);
      form.resetFields();
      await finish(vars.action === 'approve' ? `已批准${SUBJECT[vars.kind]}` : `已驳回${SUBJECT[vars.kind]}`);
    },
    onError: (error) => message.error(errorText(error)),
  });

  const declareMutation = useMutation({
    mutationFn: (id: number) => fundConfirmationApi.declare(id),
    onSuccess: async () => {
      await finish('已登记办理声明，该安排转入资金匹配任务');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const refundDeclareMutation = useMutation({
    mutationFn: (applicationId: number) => advanceSettlementsApi.declare(applicationId),
    onSuccess: async () => {
      await finish('已声明退款已办理，等待出纳核对到账');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const initiateRefundMutation = useMutation({
    mutationFn: (applicationId: number) => advanceSettlementsApi.initiateRefund(applicationId),
    onSuccess: async () => {
      await finish('已发起结清退款，等待本人完成退款并声明');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const createAdvanceFilingMutation = useMutation({
    mutationFn: (applicationId: number) => advanceFilingsApi.create({ applicationId }),
    onSuccess: async (created) => {
      await refresh();
      onDone();
      navigate(`/reimbursement/advance-filings/${created.id}`);
    },
    onError: (error) => message.error(errorText(error)),
  });

  const autoMatchMutation = useMutation({
    mutationFn: (arrangementId: number) => fundConfirmationApi.autoMatch(arrangementId),
    onSuccess: async (match) => {
      closeMatchDialog();
      await finish(`自动匹配成立，净额 ${formatMoney(match.netAmount, match.currency)}`);
    },
    onError: (error) => setMatchError(`${errorText(error)}；可改由人工选择流水`),
  });

  const manualMatchMutation = useMutation({
    mutationFn: ({ arrangementId, statementIds }: { arrangementId: number; statementIds: number[] }) =>
      fundConfirmationApi.manualMatch(arrangementId, statementIds),
    onSuccess: async (match) => {
      closeMatchDialog();
      await finish(`匹配成立，净额 ${formatMoney(match.netAmount, match.currency)}`);
    },
    onError: (error) => setMatchError(errorText(error)),
  });

  const openMatchDialog = (arrangementId: number) => {
    setMatchArrangementId(arrangementId);
    setSelectedStatementIds([]);
    setMatchError(null);
  };

  const closeMatchDialog = () => {
    setMatchArrangementId(null);
    setSelectedStatementIds([]);
    setMatchError(null);
  };

  const submitDecision = async () => {
    if (!decision) {
      return;
    }
    const values = await form.validateFields();
    decideMutation.mutate({
      kind: decision.kind,
      objectId: decision.objectId,
      action: decision.action.action,
      comment: values.comment.trim(),
    });
  };

  const approvalBody = (kind: ApprovalKind, record: PendingApprovalItem | PendingFilingApproval) => (
    <>
      <section className="sec">
        <div className="sec-label">业务详情</div>
        <Facts
          columns={1}
          items={[
            { label: '申请人', value: `${record.applicantName ?? '-'}（${record.applicantId}）` },
            { label: '公务事由', value: record.purpose ?? '-' },
            { label: '费用归属', value: record.costCenterName ?? '-' },
            { label: '金额', value: <span className="amount">{formatMoney(record.amount, record.currency)}</span> },
            record.roundNo && record.roundNo > 1
              ? { label: '提交轮次', value: `第 ${record.roundNo} 轮` }
              : null,
            { label: '审批职责', value: record.dutyLabel },
            { label: '提交时间', value: formatDate(record.submittedAt) },
          ]}
        />
      </section>
      <section className="sec">
        <div className="sec-label">可办动作与后果</div>
        {record.actions.map((action) => (
          <div key={action.action} className={`conseq${action.action === 'reject' ? ' is-bad' : ''}`}>
            <div className="conseq-act">{action.label}</div>
            <div className="conseq-text">{CONSEQUENCE[kind][action.action] ?? '按流程约定办理'}</div>
          </div>
        ))}
        <div className="sec-actions">
          {kind === 'reimbursement' && (
            <Button onClick={() => setFilingApprovalId(record.id)}>查看整单</Button>
          )}
          {record.actions.map((action) => (
            <Button
              key={action.action}
              type={action.action === 'approve' ? 'primary' : 'default'}
              danger={action.action === 'reject'}
              onClick={() => {
                form.resetFields();
                setDecision({ kind, objectId: record.id, action });
              }}
            >
              {action.label}
            </Button>
          ))}
        </div>
      </section>
    </>
  );

  const applicationBody = (record: AdvanceApplicationItem) => (
    <>
      <section className="sec">
        <div className="sec-label">业务详情</div>
        <Facts
          columns={1}
          items={[
            { label: '公务事由', value: record.purpose ?? '-' },
            { label: '费用归属', value: record.costCenterName ?? record.costCenter ?? '-' },
            { label: '金额', value: <span className="amount">{formatMoney(record.amount, record.currency)}</span> },
            { label: '状态', value: record.statusLabel },
            record.approvalComment ? { label: '审批意见', value: record.approvalComment } : null,
          ]}
        />
        <div className="sec-actions">
          <Button type="primary" onClick={() => navigate('/authorder/advance-applications')}>
            到申请页办理
          </Button>
        </div>
      </section>
    </>
  );

  const settlementBody = (objectType: string, record: AdvanceSettlementItem) => (
    <>
      <section className="sec">
        <div className="sec-label">业务详情</div>
        <Facts
          columns={1}
          items={[
            { label: '申请人', value: `${record.applicantName ?? '-'}（${record.applicantEmployeeId ?? '-'}）` },
            { label: '公务事由', value: record.purpose ?? '-' },
            { label: '费用归属', value: record.costCenterName ?? record.costCenter ?? '-' },
            { label: '申请金额', value: <span className="amount">{formatMoney(record.amount, record.currency)}</span> },
            { label: '往来余额', value: <span className="amount">{formatMoney(record.balance, record.currency)}</span> },
            { label: '结清方向', value: record.directionLabel },
            objectType === 'advanceSettlement'
              ? {
                  label: '应退金额',
                  value: <span className="amount">{formatMoney(record.refundAmount, record.currency)}</span>,
                }
              : null,
            objectType === 'advanceSettlement'
              ? { label: '退款状态', value: record.refundStatusLabel ?? '-' }
              : null,
            objectType === 'advanceSettlement'
              ? { label: '公司收款账号', value: settlementOptionsQuery.data?.companyAccountNo ?? '未配置' }
              : null,
            objectType === 'advanceSettlement'
              ? { label: '公司抬头', value: settlementOptionsQuery.data?.companyName ?? '未配置' }
              : null,
          ]}
        />
      </section>
      <section className="sec">
        <div className="sec-label">办理</div>
        {objectType === 'advanceBalance' ? (
          <>
            <Alert type="info" showIcon message="继续报销会建立一张新报销单；发起结清后由退款任务接管" />
            <div className="sec-actions">
              {can(PERM.fileAdvance) && (
                <Button
                  type="primary"
                  loading={createAdvanceFilingMutation.isPending}
                  onClick={() => createAdvanceFilingMutation.mutate(record.applicationId)}
                >
                  继续报销
                </Button>
              )}
              {can(PERM.settleAdvance) && (
                <Popconfirm
                  title="确认发起余额结清？"
                  description="将按当前往来余额形成退款安排；成立后不能再以本申请新建报销单"
                  okText="发起结清"
                  cancelText="取消"
                  onConfirm={() => initiateRefundMutation.mutate(record.applicationId)}
                >
                  <Button danger loading={initiateRefundMutation.isPending}>
                    发起结清
                  </Button>
                </Popconfirm>
              )}
            </div>
          </>
        ) : (
          <div className="sec-actions">
            {record.canDeclareRefund && (
              <Popconfirm
                title="确认已完成网银退款？"
                description="登记后该笔退款转入出纳核对到账，等待流水匹配"
                okText="确认已办理"
                cancelText="取消"
                onConfirm={() => refundDeclareMutation.mutate(record.applicationId)}
              >
                <Button type="primary" loading={refundDeclareMutation.isPending}>
                  登记已办理
                </Button>
              </Popconfirm>
            )}
            <Button onClick={() => navigate('/authorder/advance-settlements')}>到结清页查看</Button>
          </div>
        )}
      </section>
    </>
  );

  const filingBody = (objectType: string, record: DirectFiling) => (
    <section className="sec">
      <div className="sec-label">业务详情</div>
      <Facts
        columns={1}
        items={[
          { label: '公务事由', value: record.purpose ?? '-' },
          { label: '费用归属', value: record.costCenterName ?? record.costCenter ?? '-' },
          { label: '报销合计', value: <span className="amount">{formatMoney(record.reimburseTotal, record.currency)}</span> },
          { label: '状态', value: record.statusLabel },
          { label: '明细行数', value: `${record.lineCount} 行` },
          record.rejectReason ? { label: '驳回原因', value: record.rejectReason } : null,
        ]}
      />
      <div className="sec-actions">
        <Button
          type="primary"
          onClick={() =>
            navigate(
              objectType === 'directFiling'
                ? `/reimbursement/direct-filings/${record.id}`
                : `/reimbursement/advance-filings/${record.id}`,
            )
          }
        >
          到填报页办理
        </Button>
      </div>
    </section>
  );

  const arrangementBody = (taskType: string, record: ArrangementItem) => (
    <>
      <section className="sec">
        <div className="sec-label">业务详情</div>
        <Facts
          columns={1}
          items={[
            { label: '资金来源', value: record.sourceDescription ?? '-' },
            { label: '资金方向', value: record.fundDirectionLabel ?? '-' },
            { label: '对方账户', value: <span className="mono">{record.counterpartyAccount ?? '-'}</span> },
            { label: '安排金额', value: <span className="amount">{formatMoney(record.amount, record.currency)}</span> },
            { label: '安排形成时间', value: formatDate(record.matchingDate) },
            taskType === 'arrangementMatching' ? { label: '声明人', value: record.declaredBy ?? '-' } : null,
            taskType === 'arrangementMatching' ? { label: '声明时间', value: formatDate(record.declaredAt) } : null,
          ]}
        />
      </section>
      <section className="sec">
        <div className="sec-label">办理</div>
        <div className="sec-actions">
          {taskType === 'arrangementPending' ? (
            <Popconfirm
              title="确认已完成网银办理？"
              description="登记后该安排转入资金匹配任务，等待流水确认"
              okText="确认已办理"
              cancelText="取消"
              onConfirm={() => declareMutation.mutate(record.id)}
            >
              <Button type="primary" loading={declareMutation.isPending}>
                登记已办理
              </Button>
            </Popconfirm>
          ) : (
            <Button type="primary" onClick={() => openMatchDialog(record.id)}>
              核对流水
            </Button>
          )}
        </div>
      </section>
    </>
  );

  const objectBody = (current: TaskDetail) => {
    switch (current.objectType) {
      case 'advanceApproval':
        return approvalBody('advance', current.detail as PendingApprovalItem);
      case 'reimbursementApproval':
        return approvalBody('reimbursement', current.detail as PendingFilingApproval);
      case 'advanceApplication':
        return applicationBody(current.detail as AdvanceApplicationItem);
      case 'advanceBalance':
      case 'advanceSettlement':
        return settlementBody(current.objectType, current.detail as AdvanceSettlementItem);
      case 'directFiling':
      case 'advanceFiling':
        return filingBody(current.objectType, current.detail as DirectFiling);
      case 'fundArrangement':
        return arrangementBody(current.task.taskType, current.detail as ArrangementItem);
      default:
        return (
          <section className="sec">
            <Alert
              type="info"
              showIcon
              message="这条任务没有可呈现的业务详情"
              description="任务本身仍有效；如需办理请到对应业务页面。"
            />
          </section>
        );
    }
  };

  // 净额前置试算：净额＝同方向流水合计－反方向流水合计，须等于安排金额（口径不变，只把反馈提前）
  const arrangement =
    detail?.objectType === 'fundArrangement' ? (detail.detail as ArrangementItem) : null;
  const candidates = candidatesQuery.data?.items ?? [];
  const selectedStatements = candidates.filter((item) => selectedStatementIds.includes(item.id));
  const sameDirection = selectedStatements
    .filter((item) => arrangement !== null && item.fundDirection === arrangement.fundDirection)
    .reduce((sum, item) => sum + (item.amount ?? 0), 0);
  const oppositeDirection = selectedStatements
    .filter((item) => arrangement !== null && item.fundDirection !== arrangement.fundDirection)
    .reduce((sum, item) => sum + (item.amount ?? 0), 0);
  const net = sameDirection - oppositeDirection;
  const netChecked = selectedStatements.length > 0;
  const netOk = arrangement?.amount != null && Math.abs(net - arrangement.amount) < 0.005;

  return (
    <>
      <div className="detail-head">
        <div className="detail-meta">
          {detail ? (
            <>
              <Chip tone={taskSourceTone(detail.task.sourceKind)}>{taskTypeLabel(detail.task.taskType)}</Chip>
              <Chip plain>{detail.task.sourceKind === 'process' ? '流程任务' : '业务任务'}</Chip>
            </>
          ) : (
            <Chip plain>任务详情</Chip>
          )}
        </div>
        <div className="detail-title">{detail?.task.taskName ?? '任务详情'}</div>
        <div className="detail-id">
          {detail ? `任务 #${detail.task.taskId} · 已等待 ${formatElapsed(detail.task.since)}` : `任务 #${taskId}`}
        </div>
      </div>

      {detailQuery.isError && (
        <section className="sec">
          <Alert
            type="error"
            showIcon
            message={errorText(detailQuery.error)}
            action={
              <Button size="small" onClick={() => void detailQuery.refetch()}>
                重试
              </Button>
            }
          />
        </section>
      )}
      {detailQuery.isLoading && (
        <section className="sec">
          <Typography.Text type="secondary">正在读取任务详情…</Typography.Text>
        </section>
      )}
      {detail && !detailQuery.isError && (
        <>
          {detail.blockedReason && (
            <section className="sec">
              <Alert
                type="warning"
                showIcon
                message="这条任务现在读不到业务详情"
                description={detail.blockedReason}
              />
            </section>
          )}
          <section className="sec">
            <div className="sec-label">任务</div>
            <Facts
              columns={1}
              items={[
                { label: '任务说明', value: detail.task.description ?? '-' },
                {
                  label: '开始时间',
                  value: `${formatDate(detail.task.since)}（已等待 ${formatElapsed(detail.task.since)}）`,
                },
              ]}
            />
          </section>
          {detail.detail !== null && detail.objectType && objectBody(detail)}
        </>
      )}

      <FilingDetailDrawer approvalId={filingApprovalId} onClose={() => setFilingApprovalId(null)} />

      <Modal
        title={decision ? `${decision.action.label}${SUBJECT[decision.kind]}` : ''}
        open={decision !== null}
        okText={decision ? OK_TEXT[decision.kind][decision.action.action] ?? decision.action.label : ''}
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
            <Alert
              type={decision.action.action === 'approve' ? 'success' : 'warning'}
              showIcon
              message={CONSEQUENCE[decision.kind][decision.action.action]}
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

      <Modal
        title="流水核对"
        width={860}
        open={matchArrangementId !== null}
        okText="人工匹配"
        cancelText="关闭"
        confirmLoading={manualMatchMutation.isPending}
        okButtonProps={{ disabled: !netOk }}
        onCancel={closeMatchDialog}
        onOk={() => {
          if (matchArrangementId !== null && netOk) {
            manualMatchMutation.mutate({
              arrangementId: matchArrangementId,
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
                if (matchArrangementId !== null) {
                  setMatchError(null);
                  autoMatchMutation.mutate(matchArrangementId);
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
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Typography.Text type="secondary">
            净额＝同方向流水合计－反方向流水合计，须等于安排金额；流水按原金额全额计入。未勾选流水时只能自动匹配
          </Typography.Text>
          {matchError && <Alert type="error" showIcon message={matchError} />}
          {candidatesQuery.isError && (
            <Alert
              type="error"
              showIcon
              message={errorText(candidatesQuery.error)}
              action={
                <Button size="small" onClick={() => void candidatesQuery.refetch()}>
                  重试
                </Button>
              }
            />
          )}
          <Table<CandidateStatementItem>
            className="ledger"
            rowKey="id"
            size="small"
            loading={candidatesQuery.isLoading}
            dataSource={candidates}
            locale={{ emptyText: <Empty description="没有同对方账号、同基准日期的可用流水" /> }}
            pagination={false}
            rowSelection={{
              selectedRowKeys: selectedStatementIds,
              onChange: (keys) => setSelectedStatementIds(keys as number[]),
            }}
            columns={[
              { title: '流水号', dataIndex: 'bankRef', width: 160 },
              {
                title: '交易日期',
                dataIndex: 'occurredAt',
                width: 170,
                render: (value: string) => formatDate(value),
              },
              {
                title: '方向',
                dataIndex: 'fundDirectionLabel',
                width: 170,
                render: (value: string | null) => value ?? '-',
              },
              {
                title: '金额',
                dataIndex: 'amount',
                width: 130,
                align: 'right',
                render: (value: number | null, record) => (
                  <span className="amount">{formatMoney(value, record.currency)}</span>
                ),
              },
              {
                title: '对方户名',
                dataIndex: 'counterpartyName',
                ellipsis: true,
                render: (value: string | null) => value ?? '-',
              },
            ]}
          />
          {arrangement && (
            <div className={`net-bar${netChecked ? (netOk ? ' is-ok' : ' is-bad') : ''}`}>
              <span>
                <span className="k">同方向</span> <span className="v">{formatMoney(sameDirection, arrangement.currency)}</span>
              </span>
              <span className="k">－</span>
              <span>
                <span className="k">反方向</span> <span className="v">{formatMoney(oppositeDirection, arrangement.currency)}</span>
              </span>
              <span className="k">＝</span>
              <span>
                <span className="k">净额</span> <span className="v">{formatMoney(net, arrangement.currency)}</span>
              </span>
              <Chip tone={!netChecked ? 'default' : netOk ? 'ok' : 'warn'}>
                {!netChecked ? '未勾选，只能自动匹配' : netOk ? '等于安排金额，可人工匹配' : '不等于安排金额'}
              </Chip>
              <span className="k">安排金额 {formatMoney(arrangement.amount, arrangement.currency)}</span>
            </div>
          )}
        </Space>
      </Modal>
    </>
  );
}

// 抽屉形态：窄屏或从其它列表页直接打开任务详情时使用
export default function TaskDetailDrawer(props: { taskId: number | null; onClose: () => void }) {
  return (
    <Drawer
      title="任务详情"
      open={props.taskId !== null}
      width={760}
      destroyOnHidden
      onClose={props.onClose}
      className="task-drawer"
    >
      {props.taskId !== null && <TaskWorkbench key={props.taskId} taskId={props.taskId} onDone={props.onClose} />}
    </Drawer>
  );
}
