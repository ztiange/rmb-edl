import { PageContainer } from '@ant-design/pro-components';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Segmented,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  advanceSettlementsApi,
  type AdvanceRefundTaskItem,
} from '../api/authorder';
import {
  fundConfirmationApi,
  pendingArrangementsApi,
  type PendingArrangementItem,
  type PendingMatchArrangementItem,
} from '../api/fundexecution';
import {
  decideApprovalTask,
  employeeTodosApi,
  fetchApprovalTasks,
  type ApprovalKind,
  type ApprovalTask,
  type EmployeeTodoItem,
  type TaskAction,
} from '../api/workflow';
import { useAuth } from '../auth/AuthContext';
import { PERM } from '../auth/permissions';
import FilingDetailDrawer from '../components/FilingDetailDrawer';
import { advanceFilingsApi } from '../api/reimbursement';
import { errorText, formatDate, formatElapsed, formatMoney } from '../utils/format';

type Category = 'approval' | 'arrangement' | 'match' | 'refund' | 'employee';

const CATEGORY_LABEL: Record<Category, string> = {
  approval: '审批',
  arrangement: '资金办理',
  match: '资金匹配',
  refund: '备用金退款',
  employee: '员工办理',
};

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

// 统一待办条目：五类待办同一入口，卡片按办理类型表达不同的关键信息（审批看事由与金额，
// 资金办理看收款账户与金额，资金匹配看流水口径与声明人，备用金退款看应退金额与公司收款账户，
// 员工待办看草稿/驳回状态与金额），动作区各自承载该类型的办理动作。
type TodoEntry =
  | { key: string; category: 'approval'; since: string | null; record: ApprovalTask }
  | { key: string; category: 'arrangement'; since: string | null; record: PendingArrangementItem }
  | { key: string; category: 'match'; since: string | null; record: PendingMatchArrangementItem }
  | { key: string; category: 'refund'; since: string | null; record: AdvanceRefundTaskItem }
  | { key: string; category: 'employee'; since: string | null; record: EmployeeTodoItem };

// 员工待办的业务页：统一待办只给出入口，材料维护与提交仍在各自业务页办理
const EMPLOYEE_TODO: Record<
  EmployeeTodoItem['objectType'],
  { subject: string; route: string }
> = {
  advanceApplication: { subject: '备用金申请', route: '/authorder/advance-applications' },
  directFiling: { subject: '直报填报', route: '/reimbursement/direct-filings' },
  advanceFiling: { subject: '备用金填报', route: '/reimbursement/advance-filings' },
  advanceBalance: { subject: '备用金余额', route: '/reimbursement/advance-filings' },
};

// 资金类待办的明细抽屉：卡片只列关键字段，抽屉补全来源、方向、账户与形成/声明时间；
// 声明、匹配与解除仍在资金办理页执行，抽屉只提供跳转入口（办理受该页端点门禁）。
type FundDetail = {
  subject: string;
  badge: string;
  title: string;
  tab: 'pending' | 'pending-match';
  fields: { label: string; value: ReactNode }[];
};

function arrangementDetail(record: PendingArrangementItem): FundDetail {
  return {
    subject: record.sourceTypeLabel ?? '资金安排',
    badge: '待我办理',
    title: record.sourceDescription ?? '资金安排',
    tab: 'pending',
    fields: [
      { label: '安排编号', value: `#${record.id}` },
      { label: '资金来源', value: record.sourceDescription ?? '-' },
      { label: '资金方向', value: record.fundDirectionLabel ?? '-' },
      { label: '收款账户', value: record.counterpartyAccount ?? '-' },
      { label: '安排金额', value: formatMoney(record.amount, record.currency) },
      { label: '安排形成时间', value: formatDate(record.matchingDate) },
    ],
  };
}

function matchDetail(record: PendingMatchArrangementItem): FundDetail {
  return {
    subject: record.sourceTypeLabel ?? '资金安排',
    badge: '待我匹配',
    title: record.sourceDescription ?? '资金安排',
    tab: 'pending-match',
    fields: [
      { label: '安排编号', value: `#${record.id}` },
      { label: '资金来源', value: record.sourceDescription ?? '-' },
      { label: '资金方向', value: record.fundDirectionLabel ?? '-' },
      { label: '对方账户', value: record.counterpartyAccount ?? '-' },
      { label: '安排金额', value: formatMoney(record.amount, record.currency) },
      { label: '声明人', value: record.declaredBy ?? '-' },
      { label: '声明时间', value: formatDate(record.declaredAt) },
      { label: '安排形成时间', value: formatDate(record.matchingDate) },
    ],
  };
}

// 排序：跨类型唯一可比的维度是等待时长，等待最久的排最前；无时间的条目排末尾。
function sortByWaiting(entries: TodoEntry[]): TodoEntry[] {
  return [...entries].sort((a, b) => {
    if (!a.since) {
      return 1;
    }
    if (!b.since) {
      return -1;
    }
    return a.since.localeCompare(b.since);
  });
}

// 卡片骨架固定：类型标签 + 主体 + 关键字段 + 时间与停留 + 动作；差异只在字段与动作内容。
function TodoCard(props: {
  subject: string;
  subjectColor: string;
  badge: string;
  title: string;
  meta: { label: string; value: ReactNode }[];
  sinceLabel: string;
  since: string | null;
  actions: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <Card size="small" styles={{ body: { padding: '14px 16px' } }}>
      <Space direction="vertical" size={6} style={{ width: '100%' }}>
        <Space size={8} wrap>
          <Tag color={props.subjectColor} style={{ marginInlineEnd: 0 }}>
            {props.subject}
          </Tag>
          <Tag color="gold" bordered={false} style={{ marginInlineEnd: 0 }}>
            {props.badge}
          </Tag>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            已等待 {formatElapsed(props.since)}
          </Typography.Text>
        </Space>
        <Typography.Text strong ellipsis style={{ width: '100%' }} title={props.title}>
          {props.title}
        </Typography.Text>
        <Space size={24} wrap>
          {props.meta.map((item) => (
            <Typography.Text key={item.label} type="secondary" style={{ fontSize: 13 }}>
              {item.label}：{item.value}
            </Typography.Text>
          ))}
        </Space>
        <Space size={12} wrap style={{ justifyContent: 'space-between', width: '100%' }}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {props.sinceLabel} {formatDate(props.since)}
          </Typography.Text>
          <Space size={8} wrap>
            {props.actions}
          </Space>
        </Space>
        {props.extra}
      </Space>
    </Card>
  );
}

// 统一待办入口：本人名下在办的审批任务（流程任务表归属）、出纳待办理与待匹配安排、
// 借款人的备用金退款待办理（UC-01-03 步骤 4–5、REV-EXP-56），以及员工侧的申请/填报草稿与驳回待办。
// 五类待办分开加载、分开报错——某一类失败不影响其余待办可见，避免统一入口整页变空；
// 审批动作由任务类型声明（actions），办理仍受各端点业务权限门禁（REV-ORG-08：职责指定不赋权）。
export default function TodoCenterPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const advanceEnabled = can(PERM.approveAdvance);
  const filingEnabled = can(PERM.approveFiling);
  const approvalEnabled = advanceEnabled || filingEnabled;
  const fundEnabled = can(PERM.handleArrangement);
  // 备用金退款待办归借款员工本人：持有结清权限的员工才可能有这类待办
  const refundEnabled = can(PERM.settleAdvance);
  // 员工侧待办：申请、直报填报、备用金填报与余额二选一办理权限任一即可
  const employeeEnabled =
    can(PERM.applyAdvance) || can(PERM.fileDirect) || can(PERM.fileAdvance) || can(PERM.settleAdvance);

  const [filter, setFilter] = useState<'all' | Category>('all');
  const [decision, setDecision] = useState<{ action: TaskAction; record: ApprovalTask } | null>(null);
  const [detailApprovalId, setDetailApprovalId] = useState<number | null>(null);
  const [fundDetail, setFundDetail] = useState<FundDetail | null>(null);
  const [matchError, setMatchError] = useState<{ id: number; text: string } | null>(null);
  const [form] = Form.useForm<{ comment: string }>();

  const approvalsQuery = useQuery({
    queryKey: ['todo', 'approvals', advanceEnabled, filingEnabled],
    queryFn: () => fetchApprovalTasks({ advance: advanceEnabled, reimbursement: filingEnabled }),
    enabled: approvalEnabled,
  });
  const pendingQuery = useQuery({
    queryKey: ['todo', 'arrangements'],
    queryFn: () => pendingArrangementsApi.list(),
    enabled: fundEnabled,
  });
  const matchQuery = useQuery({
    queryKey: ['todo', 'matches'],
    queryFn: () => fundConfirmationApi.pendingMatch(),
    enabled: fundEnabled,
  });
  const refundQuery = useQuery({
    queryKey: ['todo', 'refunds'],
    queryFn: () => advanceSettlementsApi.refundTasks(),
    enabled: refundEnabled,
  });
  const employeeQuery = useQuery({
    queryKey: ['todo', 'employee'],
    queryFn: () => employeeTodosApi.list(),
    enabled: employeeEnabled,
  });

  const refreshTodo = async () => {
    await queryClient.invalidateQueries({ queryKey: ['todo'] });
  };

  const decideMutation = useMutation({
    mutationFn: ({ record, action, comment }: { record: ApprovalTask; action: string; comment: string }) =>
      decideApprovalTask(record.kind, record.id, action, comment),
    onSuccess: async (_data, vars) => {
      setDecision(null);
      form.resetFields();
      // 批准会形成放款/补付安排，出纳待办随之出现，故整组刷新而不只刷审批
      await refreshTodo();
      message.success(vars.action === 'approve' ? `已批准${SUBJECT[vars.record.kind]}` : `已驳回${SUBJECT[vars.record.kind]}`);
    },
    onError: (error) => message.error(errorText(error)),
  });

  const declareMutation = useMutation({
    mutationFn: (id: number) => fundConfirmationApi.declare(id),
    onSuccess: async () => {
      // 声明后该安排转入待匹配，抽屉里的原件快照已过期，先关闭再刷新
      setFundDetail(null);
      message.success('已登记办理声明，该安排转入资金匹配待办');
      await refreshTodo();
    },
    onError: (error) => message.error(errorText(error)),
  });

  // 借款人声明退款已办理：任务随之结束、安排转入出纳待匹配（UC-01-03 步骤 5、REV-EXP-56）
  const refundDeclareMutation = useMutation({
    mutationFn: (applicationId: number) => advanceSettlementsApi.declare(applicationId),
    onSuccess: async () => {
      message.success('已声明退款已办理，等待出纳核对到账');
      await refreshTodo();
    },
    onError: (error) => message.error(errorText(error)),
  });

  const createAdvanceFilingMutation = useMutation({
    mutationFn: (applicationId: number) => advanceFilingsApi.create({ applicationId }),
    onSuccess: async (created) => {
      await refreshTodo();
      navigate(`/reimbursement/advance-filings/${created.id}`);
    },
    onError: (error) => message.error(errorText(error)),
  });

  const initiateRefundMutation = useMutation({
    mutationFn: (applicationId: number) => advanceSettlementsApi.initiateRefund(applicationId),
    onSuccess: async () => {
      message.success('已发起结清退款，等待本人完成退款并声明');
      await refreshTodo();
    },
    onError: (error) => message.error(errorText(error)),
  });

  const autoMatchMutation = useMutation({
    mutationFn: (id: number) => fundConfirmationApi.autoMatch(id),
    onSuccess: async (match) => {
      setMatchError(null);
      message.success(`自动匹配成立，净额 ${formatMoney(match.netAmount, match.currency)}`);
      await refreshTodo();
    },
    onError: (error, id) => setMatchError({ id, text: `${errorText(error)}；请到资金办理页人工选择流水` }),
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
    decideMutation.mutate({ record: decision.record, action: decision.action.action, comment: values.comment.trim() });
  };

  const entries: TodoEntry[] = [
    ...(approvalsQuery.data ?? []).map(
      (record): TodoEntry => ({ key: record.key, category: 'approval', since: record.submittedAt, record }),
    ),
    ...(pendingQuery.data?.items ?? []).map(
      (record): TodoEntry => ({ key: `arrangement:${record.id}`, category: 'arrangement', since: record.matchingDate, record }),
    ),
    ...(matchQuery.data?.items ?? []).map(
      (record): TodoEntry => ({ key: `match:${record.id}`, category: 'match', since: record.declaredAt, record }),
    ),
    ...(refundQuery.data?.items ?? []).map(
      (record): TodoEntry => ({ key: `refund:${record.taskId}`, category: 'refund', since: record.requestedAt, record }),
    ),
    ...(employeeQuery.data?.items ?? []).map(
      (record): TodoEntry => ({ key: `employee:${record.taskId}`, category: 'employee', since: record.since, record }),
    ),
  ];
  const sorted = sortByWaiting(entries);
  const visible = filter === 'all' ? sorted : sorted.filter((entry) => entry.category === filter);
  const countOf = (category: Category) => entries.filter((entry) => entry.category === category).length;

  const failures: { label: string; error: unknown; retry: () => void }[] = [];
  if (approvalsQuery.isError) {
    failures.push({ label: '审批待办', error: approvalsQuery.error, retry: () => void approvalsQuery.refetch() });
  }
  if (fundEnabled && pendingQuery.isError) {
    failures.push({ label: '待办理安排', error: pendingQuery.error, retry: () => void pendingQuery.refetch() });
  }
  if (fundEnabled && matchQuery.isError) {
    failures.push({ label: '待匹配安排', error: matchQuery.error, retry: () => void matchQuery.refetch() });
  }
  if (refundEnabled && refundQuery.isError) {
    failures.push({ label: '备用金退款待办', error: refundQuery.error, retry: () => void refundQuery.refetch() });
  }
  if (employeeEnabled && employeeQuery.isError) {
    failures.push({ label: '员工待办', error: employeeQuery.error, retry: () => void employeeQuery.refetch() });
  }

  const loading =
    (approvalEnabled && approvalsQuery.isLoading) || (fundEnabled && (pendingQuery.isLoading || matchQuery.isLoading))
    || (refundEnabled && refundQuery.isLoading) || (employeeEnabled && employeeQuery.isLoading);
  const filterOptions = [
    { label: `全部 ${entries.length}`, value: 'all' },
    ...(['approval', 'arrangement', 'match', 'refund', 'employee'] as Category[])
      .filter((category) => countOf(category) > 0)
      .map((category) => ({ label: `${CATEGORY_LABEL[category]} ${countOf(category)}`, value: category })),
  ];

  const renderEntry = (entry: TodoEntry) => {
    if (entry.category === 'approval') {
      const record = entry.record;
      return (
        <TodoCard
          key={entry.key}
          subject={SUBJECT[record.kind]}
          subjectColor={record.kind === 'advance' ? 'geekblue' : 'purple'}
          badge="待我审批"
          title={record.purpose ?? '未填写公务事由'}
          meta={[
            { label: '申请人', value: `${record.applicantName ?? '-'}（${record.applicantId}）` },
            { label: '费用归属', value: record.costCenterName ?? '-' },
            { label: '金额', value: formatMoney(record.amount, record.currency) },
            ...(record.roundNo && record.roundNo > 1 ? [{ label: '轮次', value: `第 ${record.roundNo} 轮` }] : []),
          ]}
          sinceLabel="提交于"
          since={record.submittedAt}
          actions={[
            ...(record.kind === 'reimbursement'
              ? [
                  <Button key="detail" size="small" onClick={() => setDetailApprovalId(record.id)}>
                    查看详情
                  </Button>,
                ]
              : []),
            ...record.actions.map((action) => (
              <Button
                key={action.action}
                size="small"
                type={action.action === 'approve' ? 'primary' : 'default'}
                danger={action.action === 'reject'}
                onClick={() => openDecision(action, record)}
              >
                {action.label}
              </Button>
            )),
          ]}
        />
      );
    }
    if (entry.category === 'arrangement') {
      const record = entry.record;
      return (
        <TodoCard
          key={entry.key}
          subject={record.sourceTypeLabel ?? '资金安排'}
          subjectColor="blue"
          badge="待我办理"
          title={record.sourceDescription ?? '资金安排'}
          meta={[
            { label: '收款账户', value: record.counterpartyAccount ?? '-' },
            { label: '金额', value: formatMoney(record.amount, record.currency) },
            { label: '方向', value: record.fundDirectionLabel ?? '-' },
          ]}
          sinceLabel="安排形成于"
          since={record.matchingDate}
          actions={[
            <Popconfirm
              key="declare"
              title="确认已完成网银办理？"
              description="登记后该安排转入资金匹配待办，等待流水确认"
              okText="确认已办理"
              cancelText="取消"
              onConfirm={() => declareMutation.mutate(record.id)}
            >
              <Button
                size="small"
                type="primary"
                loading={declareMutation.isPending && declareMutation.variables === record.id}
              >
                登记已办理
              </Button>
            </Popconfirm>,
            <Button key="detail" size="small" onClick={() => setFundDetail(arrangementDetail(record))}>
              查看明细
            </Button>,
          ]}
        />
      );
    }
    if (entry.category === 'refund') {
      const record = entry.record;
      return (
        <TodoCard
          key={entry.key}
          subject="备用金结清"
          subjectColor="gold"
          badge="待我退款"
          title={record.purpose ?? '备用金退款'}
          meta={[
            { label: '应退金额', value: formatMoney(record.amount, record.currency) },
            { label: '公司收款账号', value: record.companyAccountNo ?? '未配置' },
            { label: '费用归属', value: record.costCenterName ?? '-' },
          ]}
          sinceLabel="退款安排形成于"
          since={record.requestedAt}
          actions={[
            <Popconfirm
              key="declareRefund"
              title="确认已完成网银退款？"
              description="登记后该笔退款转入出纳核对到账，等待流水匹配"
              okText="确认已办理"
              cancelText="取消"
              onConfirm={() => refundDeclareMutation.mutate(record.applicationId)}
            >
              <Button
                size="small"
                type="primary"
                loading={
                  refundDeclareMutation.isPending
                  && refundDeclareMutation.variables === record.applicationId
                }
              >
                登记已办理
              </Button>
            </Popconfirm>,
            <Button
              key="settlement"
              size="small"
              onClick={() => navigate('/authorder/advance-settlements')}
            >
              到结清页处理
            </Button>,
          ]}
        />
      );
    }
    if (entry.category === 'employee') {
      const record = entry.record;
      const todo = EMPLOYEE_TODO[record.objectType] ?? { subject: '员工待办', route: '/' };
      const balanceActions = record.objectType === 'advanceBalance'
        ? [
            ...(can(PERM.fileAdvance)
              ? [
                  <Button
                    key="continueFiling"
                    size="small"
                    type="primary"
                    loading={
                      createAdvanceFilingMutation.isPending
                      && createAdvanceFilingMutation.variables === record.objectId
                    }
                    onClick={() => createAdvanceFilingMutation.mutate(record.objectId)}
                  >
                    继续报销
                  </Button>,
                ]
              : []),
            ...(can(PERM.settleAdvance)
              ? [
                  <Popconfirm
                    key="initiateRefund"
                    title="确认发起余额结清？"
                    description="将按当前往来余额形成退款安排；成立后不能再以本申请新建报销单"
                    okText="发起结清"
                    cancelText="取消"
                    onConfirm={() => initiateRefundMutation.mutate(record.objectId)}
                  >
                    <Button
                      size="small"
                      danger
                      loading={
                        initiateRefundMutation.isPending
                        && initiateRefundMutation.variables === record.objectId
                      }
                    >
                      发起结清
                    </Button>
                  </Popconfirm>,
                ]
              : []),
          ]
        : null;
      return (
        <TodoCard
          key={entry.key}
          subject={todo.subject}
          subjectColor="geekblue"
          badge={record.status === 'rejected' ? '被驳回待修改' : '待我办理'}
          title={record.title ?? '未填写公务事由'}
          meta={[
            { label: '状态', value: record.statusLabel },
            {
              label: '金额',
              value: record.amount === null ? '-' : formatMoney(record.amount, record.currency),
            },
          ]}
          sinceLabel="待办生成于"
          since={record.since}
          actions={
            balanceActions ?? [
              <Button key="open" size="small" type="primary" onClick={() => navigate(todo.route)}>
                去办理
              </Button>,
            ]
          }
          extra={
            record.objectType === 'advanceBalance' ? (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                继续报销会建立一张新报销单；发起结清后由退款任务接管。
              </Typography.Text>
            ) : undefined
          }
        />
      );
    }
    const record = entry.record;
    return (
      <TodoCard
        key={entry.key}
        subject={record.sourceTypeLabel ?? '资金安排'}
        subjectColor="cyan"
        badge="待我匹配"
        title={record.sourceDescription ?? '资金安排'}
        meta={[
          { label: '对方账号', value: record.counterpartyAccount ?? '-' },
          { label: '金额', value: formatMoney(record.amount, record.currency) },
          { label: '声明人', value: record.declaredBy ?? '-' },
        ]}
        sinceLabel="声明于"
        since={record.declaredAt}
        actions={[
          <Button
            key="auto"
            size="small"
            type="primary"
            loading={autoMatchMutation.isPending && autoMatchMutation.variables === record.id}
            onClick={() => autoMatchMutation.mutate(record.id)}
          >
            自动匹配
          </Button>,
          <Button key="detail" size="small" onClick={() => setFundDetail(matchDetail(record))}>
            查看明细
          </Button>,
          <Button key="manual" size="small" onClick={() => navigate('/fundexecution/arrangements?tab=pending-match')}>
            人工匹配
          </Button>,
        ]}
        extra={
          matchError && matchError.id === record.id ? (
            <Alert type="warning" showIcon message={matchError.text} style={{ marginTop: 4 }} />
          ) : undefined
        }
      />
    );
  };

  return (
    <PageContainer
      header={{
        title: '待办',
        subTitle: '需要我处理的事项：审批、资金办理、资金匹配、备用金退款与员工填报；按等待时长倒序，等待最久的最先处理',
      }}
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        {!approvalEnabled && !fundEnabled && !refundEnabled && !employeeEnabled && (
          <Card size="small">
            <Empty description="当前账号没有审批、资金办理、备用金结清或员工办理权限，不会产生待办" />
          </Card>
        )}
        {failures.map((failure) => (
          <Alert
            key={failure.label}
            type="error"
            showIcon
            message={`${failure.label}加载失败：${errorText(failure.error)}`}
            action={
              <Button size="small" onClick={failure.retry}>
                重试
              </Button>
            }
          />
        ))}
        {entries.length > 0 && (
          <Segmented value={filter} onChange={(value) => setFilter(value as 'all' | Category)} options={filterOptions} />
        )}
        {loading && entries.length === 0 && <Card size="small" loading />}
        {!loading && entries.length === 0 && failures.length === 0
          && (approvalEnabled || fundEnabled || refundEnabled || employeeEnabled) && (
          <Card size="small">
            <Empty description="当前没有需要我处理的待办" />
          </Card>
        )}
        {visible.map((entry) => renderEntry(entry))}
      </Space>

      <FilingDetailDrawer approvalId={detailApprovalId} onClose={() => setDetailApprovalId(null)} />

      <Drawer
        title="资金安排明细"
        open={fundDetail !== null}
        width={560}
        destroyOnHidden
        onClose={() => setFundDetail(null)}
        extra={
          fundDetail ? (
            <Tag color={fundDetail.tab === 'pending' ? 'blue' : 'cyan'}>{fundDetail.badge}</Tag>
          ) : null
        }
        footer={
          fundDetail ? (
            <Space style={{ justifyContent: 'flex-end', width: '100%' }}>
              <Button onClick={() => setFundDetail(null)}>关闭</Button>
              <Button
                type="primary"
                onClick={() => {
                  const tab = fundDetail.tab;
                  setFundDetail(null);
                  navigate(`/fundexecution/arrangements?tab=${tab}`);
                }}
              >
                到资金办理页处理
              </Button>
            </Space>
          ) : null
        }
      >
        {fundDetail && (
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Space size={8} wrap>
              <Tag color={fundDetail.tab === 'pending' ? 'blue' : 'cyan'} style={{ marginInlineEnd: 0 }}>
                {fundDetail.subject}
              </Tag>
              <Typography.Text strong>{fundDetail.title}</Typography.Text>
            </Space>
            <Descriptions column={1} size="small" bordered>
              {fundDetail.fields.map((item) => (
                <Descriptions.Item key={item.label} label={item.label}>
                  {item.value}
                </Descriptions.Item>
              ))}
            </Descriptions>
            <Alert
              type="info"
              showIcon
              message="声明、匹配与解除在资金办理页执行"
              description="本抽屉只呈现安排本身，流水凭证以银行流水为准；办理入口在资金办理页对应页签。"
            />
          </Space>
        )}
      </Drawer>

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
