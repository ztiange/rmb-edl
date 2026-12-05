import { PageContainer } from '@ant-design/pro-components';
import {
  Alert,
  Button,
  Card,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  advanceFilingsApi,
  directFilingsApi,
  expenseEntriesApi,
  invoicesApi,
  type CostCenterOption,
  type DirectFiling,
  type DirectFilingLine,
  type DirectFilingLinePayload,
  type DirectFilingOptions,
  type DirectFilingStatus,
  type ExpenseEntryItem,
  type InvoiceItem,
  type InvoiceRef,
} from '../api/reimbursement';
import { errorText, formatDate, formatMoney } from '../utils/format';
import LinkAction from '../components/LinkAction';
import Facts from '../components/Facts';
import { FilingStatusTag } from '../components/Chip';

function formatDay(value: string | null): string {
  return value ? new Date(value).toLocaleDateString('zh-CN') : '-';
}

function toDateInput(value: string | null): string {
  if (!value) {
    return '';
  }
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function fromDateInput(value: string): string {
  return new Date(`${value}T00:00:00`).toISOString();
}

// 本地明细行：保存前只存在页面状态，不触发自动保存（REV-EXP-46）
interface LineDraft {
  key: string;
  entryId: number;
  occurredAt: string;
  amount: number;
  currency: string;
  scene: string;
  expenseType: string;
  paymentMethod: string;
  pairedInvoiceIds: number[];
  invoiceLabels: InvoiceRef[];
  reimburseAmount: number;
}

interface EntryFormValues {
  occurredAt: string;
  amount: number;
  scene: string;
  expenseType: string;
  paymentMethod: string;
}

interface InvoiceFormValues {
  invoiceNo: string;
  invoiceCode: string;
  issuedAt: string;
  faceAmount: number;
  faceCurrency: string;
  buyerName: string;
  buyerTaxpayerNo: string;
}

function lineToDraft(line: DirectFilingLine): LineDraft {
  return {
    key: `line-${line.id}`,
    entryId: line.entryId,
    occurredAt: line.occurredAt,
    amount: line.amount,
    currency: line.currency,
    scene: line.scene,
    expenseType: line.expenseType,
    paymentMethod: line.paymentMethod,
    pairedInvoiceIds: line.invoices.map((invoice) => invoice.id),
    invoiceLabels: line.invoices,
    reimburseAmount: line.reimburseAmount,
  };
}

function entryToDraft(entry: ExpenseEntryItem, invoices: InvoiceRef[], reimburseAmount: number): LineDraft {
  return {
    key: `new-${entry.id}-${Date.now()}`,
    entryId: entry.id,
    occurredAt: entry.occurredAt,
    amount: entry.amount,
    currency: entry.currency,
    scene: entry.scene,
    expenseType: entry.expenseType,
    paymentMethod: entry.paymentMethod,
    pairedInvoiceIds: invoices.map((invoice) => invoice.id),
    invoiceLabels: invoices,
    reimburseAmount,
  };
}

// 报销填报整页编辑器（直报 UC-02-03 / 备用金 UC-02-02，步骤 10）：
// 申请信息与报销明细同页维护，消费与票据在材料弹层登记；只有显式保存才落草稿。
// 直报可编辑事由与归属，提交同时成立申请与开户；备用金引用已放款申请，事由/归属/收款沿申请定格，
// 提交只启动报销审批。提交前明细必须保存（有未保存编辑时禁用提交）。
export default function DirectFilingEditorPage({ variant = 'direct' }: { variant?: 'direct' | 'advance' }) {
  const isAdvance = variant === 'advance';
  const listRoute = isAdvance ? '/reimbursement/advance-filings' : '/reimbursement/direct-filings';
  const detailKey = isAdvance ? 'advance-filing' : 'direct-filing';
  const listKey = isAdvance ? 'advance-filings' : 'direct-filings';
  const pageTitle = isAdvance ? '备用金填报' : '直报填报';
  const { id } = useParams<{ id: string }>();
  const filingId = Number(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [purpose, setPurpose] = useState('');
  const [costCenter, setCostCenter] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [dirty, setDirty] = useState(false);
  const hydrated = useRef(false);

  const [entryDialogOpen, setEntryDialogOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<ExpenseEntryItem | null>(null);
  const [voidEntryTarget, setVoidEntryTarget] = useState<ExpenseEntryItem | null>(null);
  const [invoiceDialogOpen, setInvoiceDialogOpen] = useState(false);
  const [recheckInvoice, setRecheckInvoice] = useState<InvoiceItem | null>(null);
  const [lineDialogOpen, setLineDialogOpen] = useState(false);
  const [editingLineKey, setEditingLineKey] = useState<string | null>(null);
  const [lineEntryId, setLineEntryId] = useState<number | null>(null);
  const [linePairedInvoiceIds, setLinePairedInvoiceIds] = useState<number[]>([]);
  const [lineAmount, setLineAmount] = useState<number | null>(null);
  const [abandonOpen, setAbandonOpen] = useState(false);

  const [entryForm] = Form.useForm<EntryFormValues>();
  const [voidForm] = Form.useForm<{ reason: string }>();
  const [invoiceForm] = Form.useForm<InvoiceFormValues>();
  const [abandonForm] = Form.useForm<{ reason: string }>();

  const detailQuery = useQuery({
    queryKey: [detailKey, filingId],
    queryFn: () => (isAdvance ? advanceFilingsApi.detail(filingId) : directFilingsApi.detail(filingId)),
    enabled: Number.isFinite(filingId) && filingId > 0,
  });
  const optionsQuery = useQuery({
    queryKey: [listKey, 'options'],
    queryFn: async (): Promise<DirectFilingOptions> => {
      if (isAdvance) {
        const advance = await advanceFilingsApi.options();
        return {
          employeeId: advance.employeeId,
          employeeName: advance.employeeName,
          receivingAccountNo: null,
          receivingAccountName: null,
          costCenters: [] as CostCenterOption[],
          companyName: advance.companyName,
          companyTaxpayerNo: advance.companyTaxpayerNo,
        };
      }
      return directFilingsApi.options();
    },
  });
  const entriesQuery = useQuery({ queryKey: ['expense-entries'], queryFn: () => expenseEntriesApi.list() });
  const invoicesQuery = useQuery({ queryKey: ['invoices'], queryFn: () => invoicesApi.list() });

  const detail = detailQuery.data;

  const hydrate = (data: DirectFiling) => {
    setPurpose(data.purpose);
    setCostCenter(data.costCenter);
    setLines(data.lines.map(lineToDraft));
    setDirty(false);
  };

  useEffect(() => {
    if (detail && !hydrated.current) {
      hydrated.current = true;
      hydrate(detail);
    }
  }, [detail]);

  // 未保存的编辑在关闭或刷新页面前提示，避免静默丢失（不做自动保存）
  useEffect(() => {
    if (!dirty) {
      return undefined;
    }
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const invalidateMaterials = () => {
    void queryClient.invalidateQueries({ queryKey: ['expense-entries'] });
    void queryClient.invalidateQueries({ queryKey: ['invoices'] });
  };

  const applySaved = (saved: DirectFiling) => {
    queryClient.setQueryData([detailKey, filingId], saved);
    hydrate(saved);
    void queryClient.invalidateQueries({ queryKey: [listKey] });
    invalidateMaterials();
  };

  const saveMutation = useMutation({
    mutationFn: (payload: { purpose: string; costCenter: string; lines: DirectFilingLinePayload[] }) =>
      isAdvance
        ? advanceFilingsApi.save(filingId, { lines: payload.lines })
        : directFilingsApi.save(filingId, payload),
    onSuccess: (saved) => {
      applySaved(saved);
      message.success('草稿已保存');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const selectEvidenceMutation = useMutation({
    mutationFn: (invoiceId: number) =>
      isAdvance
        ? advanceFilingsApi.selectEvidence(filingId, invoiceId)
        : directFilingsApi.selectEvidence(filingId, invoiceId),
    onSuccess: (saved) => {
      applySaved(saved);
      message.success('票据已选入本单并占用');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const removeEvidenceMutation = useMutation({
    mutationFn: (invoiceId: number) =>
      isAdvance
        ? advanceFilingsApi.removeEvidence(filingId, invoiceId)
        : directFilingsApi.removeEvidence(filingId, invoiceId),
    onSuccess: (saved) => {
      applySaved(saved);
      message.success('票据已移出本单并释放占用');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const submitMutation = useMutation({
    mutationFn: () => (isAdvance ? advanceFilingsApi.submit(filingId) : directFilingsApi.submit(filingId)),
    onSuccess: (saved) => {
      applySaved(saved);
      message.success(
        isAdvance
          ? '已提交：报销单进入审批，借款往来账户沿用放款时开立的那一户'
          : '已提交：费用申请生效、往来账户已开立并进入审批',
      );
    },
    onError: (error) => message.error(errorText(error)),
  });

  const abandonMutation = useMutation({
    mutationFn: (reason: string) =>
      isAdvance ? advanceFilingsApi.abandon(filingId, reason) : directFilingsApi.abandon(filingId, reason),
    onSuccess: async () => {
      setAbandonOpen(false);
      abandonForm.resetFields();
      await queryClient.invalidateQueries({ queryKey: [listKey] });
      invalidateMaterials();
      message.success('填报已作废');
      navigate(listRoute);
    },
    onError: (error) => message.error(errorText(error)),
  });

  const entryMutation = useMutation({
    mutationFn: ({ entry, values }: { entry: ExpenseEntryItem | null; values: EntryFormValues }) => {
      const payload = {
        occurredAt: fromDateInput(values.occurredAt),
        amount: values.amount,
        scene: values.scene,
        expenseType: values.expenseType,
        paymentMethod: values.paymentMethod,
      };
      return entry === null
        ? expenseEntriesApi.create(filingId, payload)
        : expenseEntriesApi.update(entry.id, payload);
    },
    onSuccess: async (_saved, variables) => {
      setEntryDialogOpen(false);
      setEditingEntry(null);
      entryForm.resetFields();
      await queryClient.invalidateQueries({ queryKey: ['expense-entries'] });
      message.success(variables.entry === null ? '消费已登记' : '消费已修改');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const voidEntryMutation = useMutation({
    mutationFn: ({ entry, reason }: { entry: ExpenseEntryItem; reason: string }) =>
      expenseEntriesApi.voidEntry(entry.id, reason),
    onSuccess: async () => {
      setVoidEntryTarget(null);
      voidForm.resetFields();
      await queryClient.invalidateQueries({ queryKey: ['expense-entries'] });
      message.success('消费已作废');
    },
    onError: (error) => message.error(errorText(error)),
  });

  const invoiceMutation = useMutation({
    mutationFn: ({ invoice, values }: { invoice: InvoiceItem | null; values: InvoiceFormValues }) => {
      const payload = {
        invoiceNo: values.invoiceNo,
        invoiceCode: values.invoiceCode ?? '',
        issuedAt: fromDateInput(values.issuedAt),
        faceAmount: values.faceAmount,
        faceCurrency: values.faceCurrency || 'CNY',
        buyerName: values.buyerName,
        buyerTaxpayerNo: values.buyerTaxpayerNo,
      };
      return invoice === null ? invoicesApi.receive(payload) : invoicesApi.recheck(invoice.id, payload);
    },
    onSuccess: async (saved) => {
      setInvoiceDialogOpen(false);
      setRecheckInvoice(null);
      invoiceForm.resetFields();
      await queryClient.invalidateQueries({ queryKey: ['invoices'] });
      if (saved.status === 'admitted') {
        message.success('票据已准入');
      } else {
        message.warning(`票据被拒：${saved.rejectionReason ?? '请检查票面'}`);
      }
    },
    onError: (error) => message.error(errorText(error)),
  });

  if (detailQuery.isLoading) {
    return <PageContainer header={{ title: pageTitle }} loading />;
  }
  if (detailQuery.isError || !detail) {
    return (
      <PageContainer header={{ title: pageTitle }} onBack={() => navigate(listRoute)}>
        <Alert type="error" showIcon message={detailQuery.isError ? errorText(detailQuery.error) : '填报不存在'} />
      </PageContainer>
    );
  }

  const editable = detail.status === 'draft' || detail.status === 'rejected';
  // 补报或作废后重建：草稿已绑定既有直报申请，事由、归属与收款账户沿申请只读（V8、REV-EXP-55）
  const boundSupplement = !isAdvance && detail.sourceApplicationId != null && detail.submittedAt == null;
  const options = optionsQuery.data;
  // 消费自登记起归属唯一一张报销单（REV-EXP-51）：本单材料页只呈现本单消费，
  // 否则会把其它单的消费当成可添加明细，并可从本页修改/作废
  const entries = (entriesQuery.data ?? []).filter((entry) => entry.filingId === filingId);
  const invoices = invoicesQuery.data ?? [];
  const detailEntryIds = new Set(detail.lines.map((line) => line.entryId));
  const selectedInvoiceIds = new Set(detail.selectedInvoices.map((invoice) => invoice.id));
  const unpairedEvidenceIds = new Set(detail.unpairedInvoices.map((invoice) => invoice.id));
  const total = lines.reduce((sum, line) => sum + line.reimburseAmount, 0);

  // 提交门禁清单：把页面上分散的门禁提示收敛成一份清单，门禁规则本身不变
  const receivingAccount = detail.receivingAccountNo ?? options?.receivingAccountNo ?? null;
  const gates = [
    {
      ok: Boolean(receivingAccount),
      text: '收款账户已就绪',
      why: '员工档案缺少收款账户，不能保存或提交',
    },
    {
      ok: Boolean(options?.companyName && options?.companyTaxpayerNo),
      text: '公司抬头与税号已配置',
      why: '缺少公司登记资料时，收票验真与提交都会被拒绝',
    },
    {
      ok: lines.length > 0,
      text: '至少一条报销明细',
      why: '还没有明细：先登记消费，再添加到报销明细',
    },
    {
      ok: detail.unpairedInvoices.length === 0,
      text: '已选票据全部配对',
      why: `有 ${detail.unpairedInvoices.length} 张已选票据未配对`,
    },
    {
      ok: !dirty,
      text: '没有未保存的修改',
      why: '有未保存的修改，保存后才能提交',
    },
  ];

  // 办理记录时间线：只用单据上已有的时点事实，按发生顺序排列
  interface FilingEvent {
    at: string;
    text: string;
    note?: string;
    bad?: boolean;
  }
  const events = ([
    detail.submittedAt
      ? {
          at: detail.submittedAt,
          text: `提交填报（${isAdvance ? '引用备用金申请' : '成立费用申请并开立往来账户'}）`,
          note: detail.roundNo > 1 ? `第 ${detail.roundNo} 轮` : undefined,
        }
      : null,
    detail.rejectedAt
      ? {
          at: detail.rejectedAt,
          text: `驳回（${detail.rejectedBy ?? '-'}）`,
          note: detail.rejectReason ?? undefined,
          bad: true,
        }
      : null,
    detail.effectiveAt
      ? { at: detail.effectiveAt, text: '批准并认账', note: '冲减往来、消耗预算' }
      : null,
    detail.abandonedAt
      ? {
          at: detail.abandonedAt,
          text: `作废（${detail.abandonedBy ?? '-'}）`,
          note: detail.abandonReason ?? undefined,
          bad: true,
        }
      : null,
  ] as Array<FilingEvent | null>)
    .filter((event): event is FilingEvent => event !== null)
    .sort((left, right) => new Date(left.at).getTime() - new Date(right.at).getTime());

  const amountText = total.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const usedEntryIds = new Set(
    lines.filter((line) => line.key !== editingLineKey).map((line) => line.entryId),
  );
  const usedInvoiceIds = new Set(
    lines
      .filter((line) => line.key !== editingLineKey)
      .flatMap((line) => line.pairedInvoiceIds),
  );
  const selectableEntries = entries.filter(
    (entry) => !usedEntryIds.has(entry.id) && (!entry.occupied || detailEntryIds.has(entry.id)),
  );
  const selectableInvoices = invoices.filter(
    (invoice) =>
      invoice.status === 'admitted' &&
      selectedInvoiceIds.has(invoice.id) &&
      !usedInvoiceIds.has(invoice.id) &&
      (!invoice.occupied || selectedInvoiceIds.has(invoice.id)),
  );
  const selectedEntry = entries.find((entry) => entry.id === lineEntryId) ?? null;

  const back = () => {
    if (dirty) {
      Modal.confirm({
        title: '放弃未保存的修改？',
        content: '当前修改尚未保存，离开后不会保留。',
        okText: '放弃并返回',
        okButtonProps: { danger: true },
        onOk: () => navigate(listRoute),
      });
      return;
    }
    navigate(listRoute);
  };

  const save = () => {
    if (!isAdvance && purpose.trim().length === 0) {
      message.warning('请输入公务事由');
      return;
    }
    if (!isAdvance && costCenter.trim().length === 0) {
      message.warning('请选择费用归属');
      return;
    }
    saveMutation.mutate({
      purpose: purpose.trim(),
      costCenter,
      lines: lines.map((line) => ({
        entryId: line.entryId,
        pairedInvoiceIds: line.pairedInvoiceIds,
        reimburseAmount: line.reimburseAmount,
      })),
    });
  };

  const submit = () => {
    if (dirty) {
      message.warning('请先保存当前修改，再提交');
      return;
    }
    if (lines.length === 0) {
      message.warning('至少需要一条报销明细');
      return;
    }
    Modal.confirm({
      title: isAdvance ? '提交备用金填报' : '提交直报填报',
      content: isAdvance
        ? '提交后报销单进入审批，本轮材料冻结；事由、归属与收款账户沿备用金申请定格，往来账户沿用放款时开立的那一户。若被驳回可修改后重新提交。'
        : '提交将同时完成三件事：费用申请生效、开立零余额往来账户、报销单进入审批。提交后本轮材料冻结；若被驳回可修改后重新提交。',
      okText: '确认提交',
      onOk: () => submitMutation.mutate(),
    });
  };

  const openAddLine = () => {
    setEditingLineKey(null);
    setLineEntryId(null);
    setLinePairedInvoiceIds([]);
    setLineAmount(null);
    setLineDialogOpen(true);
  };

  const openEditLine = (line: LineDraft) => {
    setEditingLineKey(line.key);
    setLineEntryId(line.entryId);
    setLinePairedInvoiceIds(line.pairedInvoiceIds);
    setLineAmount(line.reimburseAmount);
    setLineDialogOpen(true);
  };

  const confirmLine = () => {
    if (lineEntryId === null) {
      message.warning('请选择一条消费');
      return;
    }
    if (lineAmount === null || lineAmount <= 0) {
      message.warning('请输入大于零的报销金额');
      return;
    }
    const entry = entries.find((item) => item.id === lineEntryId);
    const invoiceLabels = invoices
      .filter((invoice) => linePairedInvoiceIds.includes(invoice.id))
      .map((invoice) => ({
        id: invoice.id,
        invoiceNo: invoice.invoiceNo,
        invoiceCode: invoice.invoiceCode,
        faceAmount: invoice.faceAmount,
        faceCurrency: invoice.faceCurrency,
      }));
    setLines((current) => {
      if (editingLineKey !== null) {
        return current.map((line) =>
          line.key === editingLineKey
            ? {
                ...line,
                pairedInvoiceIds: linePairedInvoiceIds,
                invoiceLabels,
                reimburseAmount: lineAmount,
              }
            : line,
        );
      }
      if (entry !== undefined) {
        return [...current, entryToDraft(entry, invoiceLabels, lineAmount)];
      }
      const saved = detail.lines.find((line) => line.entryId === lineEntryId);
      return [
        ...current,
        {
          key: `unsaved-${lineEntryId}-${Date.now()}`,
          entryId: lineEntryId,
          occurredAt: saved?.occurredAt ?? '',
          amount: saved?.amount ?? lineAmount,
          currency: saved?.currency ?? 'CNY',
          scene: saved?.scene ?? '-',
          expenseType: saved?.expenseType ?? '-',
          paymentMethod: saved?.paymentMethod ?? '-',
          pairedInvoiceIds: linePairedInvoiceIds,
          invoiceLabels,
          reimburseAmount: lineAmount,
        },
      ];
    });
    setDirty(true);
    setLineDialogOpen(false);
  };

  const removeLine = (key: string) => {
    setLines((current) => current.filter((line) => line.key !== key));
    setDirty(true);
  };

  const removeEvidence = (invoice: InvoiceItem) => {
    if (dirty) {
      message.warning('请先保存或放弃当前明细修改，再移出票据');
      return;
    }
    Modal.confirm({
      title: `移出票据 ${invoice.invoiceNo}`,
      content: '若票据已配对，将同次解除配对并释放本单占用；消费和报销明细保留。',
      okText: '移出本单',
      okButtonProps: { danger: true },
      onOk: () => removeEvidenceMutation.mutateAsync(invoice.id),
    });
  };

  const selectEvidence = (invoice: InvoiceItem) => {
    if (dirty) {
      message.warning('请先保存或放弃当前明细修改，再选入票据');
      return;
    }
    selectEvidenceMutation.mutate(invoice.id);
  };

  const openEntryCreate = () => {
    setEditingEntry(null);
    entryForm.resetFields();
    setEntryDialogOpen(true);
  };

  const openEntryEdit = (entry: ExpenseEntryItem) => {
    setEditingEntry(entry);
    entryForm.resetFields();
    entryForm.setFieldsValue({
      occurredAt: toDateInput(entry.occurredAt),
      amount: entry.amount,
      scene: entry.scene,
      expenseType: entry.expenseType,
      paymentMethod: entry.paymentMethod,
    });
    setEntryDialogOpen(true);
  };

  const saveEntry = async () => {
    const values = await entryForm.validateFields();
    entryMutation.mutate({ entry: editingEntry, values });
  };

  const confirmVoidEntry = async () => {
    if (!voidEntryTarget) {
      return;
    }
    const values = await voidForm.validateFields();
    voidEntryMutation.mutate({ entry: voidEntryTarget, reason: values.reason?.trim() ?? '' });
  };

  const openInvoiceReceive = () => {
    setRecheckInvoice(null);
    invoiceForm.resetFields();
    invoiceForm.setFieldsValue({
      faceCurrency: 'CNY',
      buyerName: options?.companyName ?? '',
      buyerTaxpayerNo: options?.companyTaxpayerNo ?? '',
    });
    setInvoiceDialogOpen(true);
  };

  const openInvoiceRecheck = (invoice: InvoiceItem) => {
    setRecheckInvoice(invoice);
    invoiceForm.resetFields();
    invoiceForm.setFieldsValue({
      invoiceNo: invoice.invoiceNo,
      invoiceCode: invoice.invoiceCode ?? '',
      issuedAt: toDateInput(invoice.issuedAt),
      faceAmount: invoice.faceAmount,
      faceCurrency: invoice.faceCurrency,
      buyerName: invoice.buyerName,
      buyerTaxpayerNo: invoice.buyerTaxpayerNo,
    });
    setInvoiceDialogOpen(true);
  };

  const saveInvoice = async () => {
    const values = await invoiceForm.validateFields();
    invoiceMutation.mutate({ invoice: recheckInvoice, values });
  };

  const abandon = async () => {
    const values = await abandonForm.validateFields();
    abandonMutation.mutate(values.reason?.trim() ?? '');
  };

  return (
    <PageContainer
      header={{
        title: `${pageTitle} ${detail.id}`,
        onBack: back,
        subTitle: editable
          ? isAdvance
            ? '草稿可整单修改明细；事由、归属与收款账户沿备用金申请定格'
            : '草稿可整单修改；提交前不会产生费用申请与往来账户'
          : detail.statusLabel,
        tags: <FilingStatusTag status={detail.status} label={detail.statusLabel} />,
        extra: editable
          ? [
              ...(isAdvance || detail.sourceApplicationId === null
                ? [
                    <Button
                      key="abandon"
                      danger
                      type="text"
                      onClick={() => {
                        abandonForm.resetFields();
                        setAbandonOpen(true);
                      }}
                    >
                      作废
                    </Button>,
                  ]
                : []),
              <Button
                key="submit"
                disabled={dirty || lines.length === 0}
                loading={submitMutation.isPending}
                onClick={submit}
              >
                提交填报
              </Button>,
              <Button key="save" type="primary" loading={saveMutation.isPending} onClick={save}>
                保存草稿
              </Button>,
            ]
          : undefined,
      }}
    >
      <div className="editor-layout">
        <div>
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
        {dirty && (
          <Alert
            type="warning"
            showIcon
            message="有未保存的修改"
            description="保存后才会写入草稿；提交按钮在保存前不可用。"
          />
        )}
        {detail.status === 'rejected' && (
          <Alert
            type="error"
            showIcon
            message={`第 ${detail.roundNo} 轮被驳回：${detail.rejectReason ?? '未填写驳回原因'}`}
            description={`驳回人 ${detail.rejectedBy ?? '-'}，${formatDate(detail.rejectedAt)}。修改材料后再次提交，申请与往来账户沿用同一份。`}
          />
        )}
        {detail.status === 'submitted' && (
          <Alert
            type="info"
            showIcon
            message="已提交，等待审批"
            description={
              isAdvance
                ? `报销单已引用备用金申请（申请编号 ${detail.sourceApplicationId ?? '-'}），往来账户沿用放款时开立的那一户，本轮材料只读。`
                : `费用申请已经生效并开立往来账户（申请编号 ${detail.sourceApplicationId ?? '-'}），本轮材料只读。`
            }
          />
        )}
        {!isAdvance && optionsQuery.isSuccess && !options?.receivingAccountNo && (
          <Alert
            type="warning"
            showIcon
            message="员工档案缺少收款账户"
            description="缺少收款账户时不能保存或提交，请先在员工管理中补全。"
          />
        )}
        {optionsQuery.isSuccess && !options?.companyName && (
          <Alert
            type="warning"
            showIcon
            message="公司登记资料未配置"
            description="缺少公司全称或纳税人识别号时，收票验真与提交都会被拒绝。"
          />
        )}

        <Card className="sheet" title="申请信息">
          <Facts
            items={[
              { label: '申请人', value: `${options?.employeeName ?? '-'}（${options?.employeeId ?? '-'}）` },
              {
                label: '收款账户',
                value: receivingAccount
                  ? `${receivingAccount}${detail.receivingAccountName ? `（${detail.receivingAccountName}）` : ''}`
                  : '员工档案缺少收款账户',
              },
              { label: '公司抬头', value: options?.companyName ?? '-' },
              { label: '纳税人识别号', value: options?.companyTaxpayerNo ?? '-' },
            ]}
          />
          <div style={{ marginTop: 16 }}>
            {isAdvance ? (
              <Facts
                columns={1}
                items={[
                  { label: '公务事由', value: detail.purpose || '-' },
                  {
                    label: '费用归属',
                    value: `${detail.costCenterName ?? detail.costCenter ?? '-'}（沿备用金申请定格，不可修改）`,
                  },
                ]}
              />
            ) : (
              <Form layout="vertical">
                <Form.Item label="公务事由" required style={{ marginBottom: 16 }}>
                  <Input.TextArea
                    value={purpose}
                    disabled={!editable || boundSupplement}
                    rows={3}
                    maxLength={200}
                    showCount
                    placeholder="填写本次公务事由"
                    onChange={(event) => {
                      setPurpose(event.target.value);
                      setDirty(true);
                    }}
                  />
                </Form.Item>
                <Form.Item
                  label="费用归属"
                  required
                  style={{ marginBottom: 0 }}
                  extra={boundSupplement ? '补报的事由与费用归属沿原申请，不可修改' : undefined}
                >
                  <Select
                    value={costCenter || undefined}
                    disabled={!editable || boundSupplement}
                    loading={optionsQuery.isLoading}
                    placeholder="选择费用归属"
                    options={(options?.costCenters ?? []).map((item) => ({
                      value: item.code,
                      label: `${item.code} ${item.name}`,
                    }))}
                    onChange={(value) => {
                      setCostCenter(value);
                      setDirty(true);
                    }}
                  />
                </Form.Item>
              </Form>
            )}
          </div>
        </Card>

        <Card
          className="sheet"
          title="报销明细"
          extra={
            editable ? (
              <Button onClick={openAddLine} disabled={entries.length === 0}>
                添加明细
              </Button>
            ) : undefined
          }
        >
          <Table<LineDraft>
            rowKey="key"
            size="small"
            dataSource={lines}
            pagination={false}
            locale={{ emptyText: <Empty description="还没有明细：先登记消费，再添加到报销明细" /> }}
            columns={[
              {
                title: '消费日期',
                dataIndex: 'occurredAt',
                width: 130,
                render: (value: string) => formatDay(value),
              },
              {
                title: '场景 / 类型',
                width: 180,
                render: (_value, line) => `${line.scene} / ${line.expenseType}（${line.paymentMethod}）`,
              },
              {
                title: '消费金额',
                dataIndex: 'amount',
                width: 140,
                align: 'right',
                render: (value: number, line) => formatMoney(value, line.currency),
              },
              {
                title: '票据',
                width: 220,
                render: (_value, line) =>
                  line.pairedInvoiceIds.length === 0
                    ? <Tag color="orange">缺票据</Tag>
                    : line.invoiceLabels.map((invoice) => <Tag key={invoice.id}>{invoice.invoiceNo}</Tag>),
              },
              {
                title: '报销金额',
                dataIndex: 'reimburseAmount',
                width: 140,
                align: 'right',
                render: (value: number) => formatMoney(value, 'CNY'),
              },
              ...(editable
                ? [
                    {
                      title: '操作',
                      width: 120,
                      render: (_value: unknown, line: LineDraft) => (
                        <Space size={12}>
                          <LinkAction onClick={() => openEditLine(line)}>修改</LinkAction>
                          <LinkAction onClick={() => removeLine(line.key)}>移除</LinkAction>
                        </Space>
                      ),
                    },
                  ]
                : []),
            ]}
            summary={() =>
              editable ? (
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} colSpan={4}>
                    <Typography.Text strong>合计</Typography.Text>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={4} align="right">
                    <Typography.Text strong>{formatMoney(total, 'CNY')}</Typography.Text>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell index={5} />
                </Table.Summary.Row>
              ) : null
            }
          />
        </Card>

        {editable && (
          <Card className="sheet" title="材料">
            {detail.unpairedInvoices.length > 0 && (
              <Alert
                type="warning"
                showIcon
                message={`本单有 ${detail.unpairedInvoices.length} 张已选未配对票据`}
                description={`${detail.unpairedInvoices.map((invoice) => invoice.invoiceNo).join('、')}。草稿可以暂存；提交前必须全部配对。`}
                style={{ marginBottom: 16 }}
              />
            )}
            <Tabs
              items={[
                {
                  key: 'entries',
                  label: `消费登记（${entries.length}）`,
                  children: (
                    <Space direction="vertical" size={12} style={{ width: '100%' }}>
                      <Space>
                        <Button onClick={openEntryCreate}>登记消费</Button>
                        <Typography.Text type="secondary">被明细征召的消费不可修改或作废</Typography.Text>
                      </Space>
                      <Table<ExpenseEntryItem>
                        rowKey="id"
                        size="small"
                        loading={entriesQuery.isLoading}
                        dataSource={entries}
                        pagination={{ pageSize: 5, hideOnSinglePage: true }}
                        locale={{ emptyText: <Empty description="还没有消费登记" /> }}
                        columns={[
                          {
                            title: '消费日期',
                            dataIndex: 'occurredAt',
                            width: 130,
                            render: (value: string) => formatDay(value),
                          },
                          { title: '场景', dataIndex: 'scene', width: 120 },
                          { title: '类型', dataIndex: 'expenseType', width: 120 },
                          { title: '支付方式', dataIndex: 'paymentMethod', width: 120 },
                          {
                            title: '金额',
                            dataIndex: 'amount',
                            width: 140,
                            align: 'right',
                            render: (value: number, record) => formatMoney(value, record.currency),
                          },
                          {
                            title: '状态',
                            dataIndex: 'occupied',
                            width: 110,
                            render: (occupied: boolean) =>
                              occupied ? <Tag>已被占用</Tag> : <Tag color="green">可用</Tag>,
                          },
                          {
                            title: '操作',
                            width: 120,
                            render: (_value, record) =>
                              record.occupied ? (
                                <Typography.Text type="secondary">-</Typography.Text>
                              ) : (
                                <Space size={12}>
                                  <LinkAction onClick={() => openEntryEdit(record)}>修改</LinkAction>
                                  <LinkAction
                                    onClick={() => {
                                      voidForm.resetFields();
                                      setVoidEntryTarget(record);
                                    }}
                                  >
                                    作废
                                  </LinkAction>
                                </Space>
                              ),
                          },
                        ]}
                      />
                    </Space>
                  ),
                },
                {
                  key: 'invoices',
                  label: `票据登记（${invoices.length}）`,
                  children: (
                    <Space direction="vertical" size={12} style={{ width: '100%' }}>
                      <Space>
                        <Button onClick={openInvoiceReceive}>收票</Button>
                        <Typography.Text type="secondary">
                          购买方须与公司登记一致；先选入本单，再与一条明细配对。
                        </Typography.Text>
                      </Space>
                      <Table<InvoiceItem>
                        rowKey="id"
                        size="small"
                        loading={invoicesQuery.isLoading}
                        dataSource={invoices}
                        pagination={{ pageSize: 5, hideOnSinglePage: true }}
                        locale={{ emptyText: <Empty description="还没有票据" /> }}
                        columns={[
                          { title: '发票号码', dataIndex: 'invoiceNo', width: 170 },
                          { title: '代码', dataIndex: 'invoiceCode', width: 100 },
                          {
                            title: '开票日期',
                            dataIndex: 'issuedAt',
                            width: 120,
                            render: (value: string) => formatDay(value),
                          },
                          {
                            title: '票面金额',
                            dataIndex: 'faceAmount',
                            width: 140,
                            align: 'right',
                            render: (value: number, record) => formatMoney(value, record.faceCurrency),
                          },
                          {
                            title: '状态',
                            dataIndex: 'status',
                            width: 120,
                            render: (_value, record) => (
                              <Space direction="vertical" size={0}>
                                <Tag color={record.status === 'admitted' ? 'green' : record.status === 'rejected' ? 'red' : 'default'}>
                                  {record.statusLabel}
                                </Tag>
                                {record.rejectionReason && (
                                  <Typography.Text type="danger" style={{ fontSize: 12 }}>
                                    {record.rejectionReason}
                                  </Typography.Text>
                                )}
                              </Space>
                            ),
                          },
                          {
                            title: '占用',
                            dataIndex: 'occupied',
                            width: 100,
                            render: (occupied: boolean, record) =>
                              selectedInvoiceIds.has(record.id) ? (
                                unpairedEvidenceIds.has(record.id)
                                  ? <Tag color="orange">本单未配对</Tag>
                                  : <Tag color="blue">本单已配对</Tag>
                              ) : occupied ? <Tag>已被占用</Tag> : '-',
                          },
                          {
                            title: '操作',
                            width: 120,
                            render: (_value, record) => (
                              <Space size={12}>
                                {record.status === 'rejected' && (
                                  <LinkAction onClick={() => openInvoiceRecheck(record)}>重验</LinkAction>
                                )}
                                {selectedInvoiceIds.has(record.id) && (
                                  <LinkAction onClick={() => removeEvidence(record)}>移出本单</LinkAction>
                                )}
                                {record.status === 'admitted'
                                  && !selectedInvoiceIds.has(record.id)
                                  && !record.occupied && (
                                  <LinkAction onClick={() => selectEvidence(record)}>选入本单</LinkAction>
                                )}
                              </Space>
                            ),
                          },
                        ]}
                      />
                    </Space>
                  ),
                },
              ]}
            />
          </Card>
        )}

        {detail.submittedAt && (
          <Card className="sheet" title="办理记录">
            <ul className="timeline">
              {events.map((event, index) => (
                <li
                  key={`${event.at}-${event.text}`}
                  className={`tl-item${event.bad ? ' is-bad' : ''}${
                    index === events.length - 1 && !event.bad ? ' is-current' : ''
                  }`}
                >
                  <div className="tl-time">{formatDate(event.at)}</div>
                  <div className="tl-text">{event.text}</div>
                  {event.note && <div className="tl-note">{event.note}</div>}
                </li>
              ))}
            </ul>
          </Card>
        )}
          </Space>
        </div>

        <aside className="rail">
          <div className="rail-card">
            <div className="amount-hero">
              <div className="label">报销合计</div>
              <div className="value">
                {amountText}
                <span className="cur">{detail.currency ?? 'CNY'}</span>
              </div>
            </div>
            <div className="rc-body">
              <Facts
                columns={1}
                items={[
                  { label: '明细', value: `${lines.length} 行` },
                  { label: '票据', value: `${detail.selectedInvoices.length} 张` },
                  { label: '提交轮次', value: detail.roundNo > 0 ? `第 ${detail.roundNo} 轮` : '未提交' },
                  {
                    label: '费用申请',
                    value:
                      detail.sourceApplicationId != null
                        ? `#${detail.sourceApplicationId}`
                        : isAdvance
                          ? '-'
                          : '提交后成立',
                  },
                  {
                    label: '往来账户',
                    value: isAdvance ? '沿用放款时开立' : detail.effectiveAt ? '已开立' : '提交后开立',
                  },
                ]}
              />
            </div>
          </div>

          {editable ? (
            <div className="rail-card">
              <div className="rc-head">提交门禁</div>
              <div className="rc-body">
                <ul className="gates">
                  {gates.map((gate) => (
                    <li key={gate.text} className={`gate ${gate.ok ? 'is-ok' : 'is-no'}`}>
                      <span className="gate-mark">{gate.ok ? '✓' : '!'}</span>
                      <span>
                        {gate.text}
                        <span className="gate-why">{gate.ok ? '已满足' : gate.why}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <div className="rail-card">
              <div className="rc-head">认账结果</div>
              <div className="rc-body">
                <Facts
                  columns={1}
                  items={[
                    { label: '生效时间', value: formatDate(detail.effectiveAt) },
                    { label: '提交时间', value: formatDate(detail.submittedAt) },
                    {
                      label: '费用申请',
                      value: detail.sourceApplicationId != null ? `#${detail.sourceApplicationId}` : '-',
                    },
                    {
                      label: '往来账户',
                      value: isAdvance ? '沿用放款时开立' : detail.effectiveAt ? '已开立' : '提交后开立',
                    },
                  ]}
                />
              </div>
            </div>
          )}
        </aside>
      </div>

      <Modal
        title={editingEntry ? '修改消费' : '登记消费'}
        open={entryDialogOpen}
        okText="保存"
        confirmLoading={entryMutation.isPending}
        destroyOnHidden
        onOk={saveEntry}
        onCancel={() => {
          setEntryDialogOpen(false);
          setEditingEntry(null);
          entryForm.resetFields();
        }}
      >
        <Form form={entryForm} layout="vertical" preserve={false}>
          <Form.Item
            name="occurredAt"
            label="消费日期"
            rules={[{ required: true, message: '请选择消费日期' }]}
          >
            <Input type="date" />
          </Form.Item>
          <Form.Item name="amount" label="消费金额（CNY）" rules={[{ required: true, message: '请输入消费金额' }]}>
            <InputNumber style={{ width: '100%' }} min={0.01} precision={2} addonAfter="元" />
          </Form.Item>
          <Form.Item name="scene" label="消费场景" rules={[{ required: true, whitespace: true, message: '请输入消费场景' }]}>
            <Input maxLength={50} placeholder="如：差旅、业务招待" />
          </Form.Item>
          <Form.Item
            name="expenseType"
            label="费用类型"
            rules={[{ required: true, whitespace: true, message: '请输入费用类型' }]}
          >
            <Input maxLength={50} placeholder="如：交通、住宿" />
          </Form.Item>
          <Form.Item
            name="paymentMethod"
            label="支付方式"
            rules={[{ required: true, whitespace: true, message: '请输入支付方式' }]}
          >
            <Input maxLength={50} placeholder="如：支付宝、公务卡" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={voidEntryTarget ? `作废消费 ${voidEntryTarget.id}` : '作废消费'}
        open={voidEntryTarget !== null}
        okText="作废"
        okButtonProps={{ danger: true }}
        confirmLoading={voidEntryMutation.isPending}
        destroyOnHidden
        onOk={confirmVoidEntry}
        onCancel={() => {
          setVoidEntryTarget(null);
          voidForm.resetFields();
        }}
      >
        <Alert type="warning" showIcon message="作废后不可再用于报销" style={{ marginBottom: 16 }} />
        <Form form={voidForm} layout="vertical" preserve={false}>
          <Form.Item name="reason" label="作废原因" extra="随消费留痕">
            <Input autoFocus maxLength={200} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={recheckInvoice ? `重验票据 ${recheckInvoice.invoiceNo}` : '收票'}
        open={invoiceDialogOpen}
        okText={recheckInvoice ? '重新验真' : '收票并验真'}
        confirmLoading={invoiceMutation.isPending}
        destroyOnHidden
        onOk={saveInvoice}
        onCancel={() => {
          setInvoiceDialogOpen(false);
          setRecheckInvoice(null);
          invoiceForm.resetFields();
        }}
      >
        {recheckInvoice?.rejectionReason && (
          <Alert
            type="error"
            showIcon
            message={`上次被拒：${recheckInvoice.rejectionReason}`}
            style={{ marginBottom: 16 }}
          />
        )}
        <Form form={invoiceForm} layout="vertical" preserve={false}>
          <Form.Item
            name="invoiceNo"
            label="发票号码"
            rules={[{ required: true, whitespace: true, message: '请输入发票号码' }]}
          >
            <Input autoFocus maxLength={40} />
          </Form.Item>
          <Form.Item name="invoiceCode" label="发票代码">
            <Input maxLength={40} />
          </Form.Item>
          <Form.Item name="issuedAt" label="开票日期" rules={[{ required: true, message: '请选择开票日期' }]}>
            <Input type="date" />
          </Form.Item>
          <Form.Item name="faceAmount" label="票面金额" rules={[{ required: true, message: '请输入票面金额' }]}>
            <InputNumber style={{ width: '100%' }} min={0.01} precision={2} />
          </Form.Item>
          <Form.Item
            name="faceCurrency"
            label="票面币种"
            rules={[{ required: true, message: '请选择币种' }]}
          >
            <Select options={[{ value: 'CNY', label: 'CNY（本期仅准入人民币）' }]} />
          </Form.Item>
          <Form.Item
            name="buyerName"
            label="购买方名称"
            rules={[{ required: true, whitespace: true, message: '请输入购买方名称' }]}
          >
            <Input maxLength={100} />
          </Form.Item>
          <Form.Item
            name="buyerTaxpayerNo"
            label="购买方纳税人识别号"
            rules={[{ required: true, whitespace: true, message: '请输入购买方纳税人识别号' }]}
          >
            <Input maxLength={40} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="添加报销明细"
        open={lineDialogOpen}
        okText={editingLineKey === null ? '添加' : '保存明细'}
        destroyOnHidden
        onOk={confirmLine}
        onCancel={() => setLineDialogOpen(false)}
        width={640}
      >
        <Form layout="vertical">
          <Form.Item label="消费" required extra="只列本人未被其他报销占用的消费">
            <Select
              showSearch
              value={lineEntryId ?? undefined}
              placeholder="选择消费"
              optionFilterProp="label"
              loading={entriesQuery.isLoading}
              options={selectableEntries.map((entry) => ({
                value: entry.id,
                label: `${formatDay(entry.occurredAt)}｜${entry.scene}｜${entry.expenseType}｜${formatMoney(entry.amount, entry.currency)}`,
              }))}
              onChange={(value: number) => {
                setLineEntryId(value);
                const entry = entries.find((item) => item.id === value);
                setLineAmount(entry?.amount ?? null);
              }}
            />
          </Form.Item>
          {selectedEntry && (
            <Typography.Text type="secondary">
              消费金额 {formatMoney(selectedEntry.amount, selectedEntry.currency)}（{selectedEntry.paymentMethod}）
            </Typography.Text>
          )}
          <Form.Item
            label="票据"
            extra="只列已选入本单且未被其他明细配对的票据；一张票据只能配一条明细"
            style={{ marginTop: 16 }}
          >
            <Select
              mode="multiple"
              value={linePairedInvoiceIds}
              placeholder={selectableInvoices.length === 0 ? '请先在“票据登记”中选入本单' : '选择本单票据（可多选）'}
              optionFilterProp="label"
              loading={invoicesQuery.isLoading}
              options={selectableInvoices.map((invoice) => ({
                value: invoice.id,
                label: `${invoice.invoiceNo}｜${formatMoney(invoice.faceAmount, invoice.faceCurrency)}`,
              }))}
              onChange={(values: number[]) => setLinePairedInvoiceIds(values)}
            />
          </Form.Item>
          <Form.Item label="报销金额（CNY）" required extra="默认取消费金额，可按实际可报销金额调整">
            <InputNumber
              style={{ width: '100%' }}
              min={0.01}
              precision={2}
              value={lineAmount}
              addonAfter="元"
              onChange={(value) => setLineAmount(value)}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={isAdvance ? '作废备用金填报' : '作废直报填报'}
        open={abandonOpen}
        okText="作废"
        okButtonProps={{ danger: true }}
        confirmLoading={abandonMutation.isPending}
        destroyOnHidden
        onOk={abandon}
        onCancel={() => {
          setAbandonOpen(false);
          abandonForm.resetFields();
        }}
      >
        <Alert
          type="warning"
          showIcon
          message="作废后不可再提交，需要报销时请另起新填报"
          description={
            isAdvance
              ? '作废会释放本填报占用的消费与票据；原备用金申请与借款往来账户不受影响，可另起填报继续报销。'
              : '作废会释放本填报占用的消费与票据。已成立且被驳回的填报，其费用申请保留但不再复用。'
          }
          style={{ marginBottom: 16 }}
        />
        <Form form={abandonForm} layout="vertical" preserve={false}>
          <Form.Item name="reason" label="放弃原因" extra="随填报留痕，便于日后追溯">
            <Input autoFocus maxLength={200} />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
