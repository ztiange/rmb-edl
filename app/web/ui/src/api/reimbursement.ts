import { api } from './client';

// 直报填报（UC-02-03、REV-EXP-45/46）：一份草稿整单填写事由、归属、消费、票据与明细，
// 一次提交同时成立直报费用申请、开立零余额往来账户并提交报销单；草稿不产生申请与账户。
export type DirectFilingStatus = 'draft' | 'rejected' | 'submitted' | 'effective' | 'settled' | 'abandoned';

export interface CostCenterOption {
  code: string;
  name: string;
}

// 前置信息：收款账户取自员工主数据（只读），费用归属来自外部成本中心，公司抬头供收票与提交提示
export interface DirectFilingOptions {
  employeeId: string;
  employeeName: string;
  receivingAccountNo: string | null;
  receivingAccountName: string | null;
  costCenters: CostCenterOption[];
  companyName: string | null;
  companyTaxpayerNo: string | null;
}

export interface InvoiceRef {
  id: number;
  invoiceNo: string;
  invoiceCode: string;
  faceAmount: number;
  faceCurrency: string;
}

export interface DirectFilingLine {
  id: number;
  entryId: number;
  occurredAt: string;
  amount: number;
  currency: string;
  scene: string;
  expenseType: string;
  paymentMethod: string;
  reimburseAmount: number;
  invoices: InvoiceRef[];
}

export interface DirectFiling {
  id: number;
  purpose: string;
  costCenter: string;
  costCenterName: string | null;
  status: DirectFilingStatus;
  statusLabel: string;
  roundNo: number;
  currency: string;
  receivingAccountNo: string | null;
  receivingAccountName: string | null;
  reimburseTotal: number;
  lineCount: number;
  submittedAt: string | null;
  effectiveAt: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectReason: string | null;
  abandonedBy: string | null;
  abandonedAt: string | null;
  abandonReason: string | null;
  sourceApplicationId: number | null;
  selectedInvoices: InvoiceRef[];
  unpairedInvoices: InvoiceRef[];
  lines: DirectFilingLine[];
}

export interface DirectFilingPage {
  items: DirectFiling[];
  total: number;
  page: number;
  size: number;
}

export interface DirectFilingLinePayload {
  entryId: number;
  pairedInvoiceIds: number[];
  reimburseAmount: number;
}

export interface DirectFilingSavePayload {
  purpose: string;
  costCenter: string;
  lines: DirectFilingLinePayload[];
}

const filingBase = '/api/reimbursement/direct-filings';

const filingPath = (id: number) => `${filingBase}/${id}`;

// 本人办理（REV-EXP-13）：非本人填报后端按「不存在」处理，页面不提供代办入口。
export const directFilingsApi = {
  list: ({ page, size }: { page: number; size: number }) => {
    const params = new URLSearchParams({ page: String(page), size: String(size) });
    return api.get<DirectFilingPage>(`${filingBase}?${params.toString()}`);
  },
  options: () => api.get<DirectFilingOptions>(`${filingBase}/options`),
  create: (payload: { purpose: string; costCenter: string }) =>
    api.post<DirectFiling>(filingBase, payload),
  // 补报或作废后重建（V8）：从已生效直报申请进入，创建即绑定，事由与归属沿申请只读（REV-EXP-55）
  createOnApplication: (applicationId: number) =>
    api.post<DirectFiling>(`${filingBase}/from-application/${applicationId}`),
  detail: (id: number) => api.get<DirectFiling>(filingPath(id)),
  // 整单保存：事由、归属与明细一次替换（V1），未保存的编辑不会被自动提交
  save: (id: number, payload: DirectFilingSavePayload) =>
    api.put<DirectFiling>(filingPath(id), payload),
  selectEvidence: (id: number, invoiceId: number) =>
    api.post<DirectFiling>(`${filingPath(id)}/evidences/${invoiceId}/select`),
  pairEvidence: (id: number, lineId: number, invoiceId: number) =>
    api.post<DirectFiling>(`${filingPath(id)}/evidences/${invoiceId}/pair/${lineId}`),
  unpairEvidence: (id: number, lineId: number, invoiceId: number) =>
    api.post<DirectFiling>(`${filingPath(id)}/evidences/${invoiceId}/unpair/${lineId}`),
  removeEvidence: (id: number, invoiceId: number) =>
    api.del<DirectFiling>(`${filingPath(id)}/evidences/${invoiceId}`),
  // 一次提交：门禁先于申请建立，申请生效、开户与报销单提交同成败（步骤 4–6）
  submit: (id: number) => api.post<DirectFiling>(`${filingPath(id)}/submit`),
  // 作废草稿：终端留痕并释放占用；已提交过的填报不能作废（V2、REV-EXP-46）
  abandon: (id: number, reason: string) =>
    api.post<DirectFiling>(`${filingPath(id)}/abandon`, { reason }),
};

// 备用金填报（UC-02-02 步骤 1–4、V11）：引用已放款备用金申请整单填报消费与票据明细，
// 事由、归属与收款账户沿申请定格不可改；申请与往来账户已随放款成立，提交只启动报销审批。
// 报销单 DTO 与直报共用同一形状（DirectFiling），sourceApplicationId 指向所引用的备用金申请。
export interface AdvanceApplicationOption {
  id: number;
  purpose: string;
  costCenter: string;
  costCenterName: string | null;
  amount: number;
  currency: string;
  receivingAccountNo: string | null;
  receivingAccountName: string | null;
  balance: number | null;
  // 放款后系统已预建（或员工已建）的活动报销草稿；有值时页面直接进入填报，不再新建（REV-EXP-55）
  activeOrderId: number | null;
}

export interface AdvanceFilingOptions {
  employeeId: string;
  employeeName: string;
  companyName: string | null;
  companyTaxpayerNo: string | null;
  applications: AdvanceApplicationOption[];
}

// 整单保存只替换明细；事由与归属沿申请定格，不接受编辑。
export interface AdvanceFilingSavePayload {
  lines: DirectFilingLinePayload[];
}

const advanceFilingBase = '/api/reimbursement/advance-filings';

const advanceFilingPath = (id: number) => `${advanceFilingBase}/${id}`;

export const advanceFilingsApi = {
  list: ({ page, size }: { page: number; size: number }) => {
    const params = new URLSearchParams({ page: String(page), size: String(size) });
    return api.get<DirectFilingPage>(`${advanceFilingBase}?${params.toString()}`);
  },
  options: () => api.get<AdvanceFilingOptions>(`${advanceFilingBase}/options`),
  create: (payload: { applicationId: number }) =>
    api.post<DirectFiling>(advanceFilingBase, payload),
  detail: (id: number) => api.get<DirectFiling>(advanceFilingPath(id)),
  save: (id: number, payload: AdvanceFilingSavePayload) =>
    api.put<DirectFiling>(advanceFilingPath(id), payload),
  selectEvidence: (id: number, invoiceId: number) =>
    api.post<DirectFiling>(`${advanceFilingPath(id)}/evidences/${invoiceId}/select`),
  pairEvidence: (id: number, lineId: number, invoiceId: number) =>
    api.post<DirectFiling>(`${advanceFilingPath(id)}/evidences/${invoiceId}/pair/${lineId}`),
  unpairEvidence: (id: number, lineId: number, invoiceId: number) =>
    api.post<DirectFiling>(`${advanceFilingPath(id)}/evidences/${invoiceId}/unpair/${lineId}`),
  removeEvidence: (id: number, invoiceId: number) =>
    api.del<DirectFiling>(`${advanceFilingPath(id)}/evidences/${invoiceId}`),
  submit: (id: number) => api.post<DirectFiling>(`${advanceFilingPath(id)}/submit`),
  abandon: (id: number, reason: string) =>
    api.post<DirectFiling>(`${advanceFilingPath(id)}/abandon`, { reason }),
};

// 消费登记（UC-02-01）：本人登记的流水，被直报明细征召后不可修改或作废。
export interface ExpenseEntryItem {
  id: number;
  occurredAt: string;
  amount: number;
  currency: string;
  scene: string;
  expenseType: string;
  paymentMethod: string;
  occupied: boolean;
}

export interface ExpenseEntryPayload {
  occurredAt: string;
  amount: number;
  scene: string;
  expenseType: string;
  paymentMethod: string;
}

const entryBase = '/api/reimbursement/entries';

export const expenseEntriesApi = {
  list: () => api.get<ExpenseEntryItem[]>(entryBase),
  create: (payload: ExpenseEntryPayload) => api.post<ExpenseEntryItem>(entryBase, payload),
  update: (id: number, payload: ExpenseEntryPayload) =>
    api.put<ExpenseEntryItem>(`${entryBase}/${id}`, payload),
  voidEntry: (id: number, reason: string) =>
    api.post<ExpenseEntryItem>(`${entryBase}/${id}/void`, { reason }),
};

// 收票与准入（UC-16-01）：被拒票据可纠正票面后重验；已准入票据被直报明细征召后不可再作他用。
export type InvoiceStatus = 'admitted' | 'rejected' | 'received';

export interface InvoiceItem {
  id: number;
  invoiceNo: string;
  invoiceCode: string;
  issuedAt: string;
  faceAmount: number;
  faceCurrency: string;
  buyerName: string;
  buyerTaxpayerNo: string;
  status: InvoiceStatus;
  statusLabel: string;
  occupied: boolean;
  checkedAt: string | null;
  rejectionReason: string | null;
  duplicateInvoiceNo: string | null;
}

export interface InvoicePayload {
  invoiceNo: string;
  invoiceCode: string;
  issuedAt: string;
  faceAmount: number;
  faceCurrency: string;
  buyerName: string;
  buyerTaxpayerNo: string;
}

const invoiceBase = '/api/reimbursement/invoices';

export const invoicesApi = {
  list: () => api.get<InvoiceItem[]>(invoiceBase),
  receive: (payload: InvoicePayload) => api.post<InvoiceItem>(invoiceBase, payload),
  recheck: (id: number, payload: InvoicePayload) =>
    api.post<InvoiceItem>(`${invoiceBase}/${id}/recheck`, payload),
};

// 报销审批（UC-02-02 步骤 5–6、REV-EXP-47）：每个提交轮次一个系统流程实例，
// 按「财务审批」职责呈现本人待办；整单批准即认账，驳回回同一报销单草稿。
export interface PendingFilingApproval {
  id: number;
  filingId: number;
  applicantId: string;
  applicantName: string | null;
  purpose: string;
  costCenter: string;
  costCenterName: string | null;
  amount: number;
  currency: string;
  roundNo: number;
  dutyCode: string;
  dutyLabel: string;
  submittedAt: string;
  outcome: string;
  taskId: number | null;
  actions: import('./authorder').TaskAction[];
}

export interface PendingFilingApprovalPage {
  items: PendingFilingApproval[];
  total: number;
}

const approvalBase = '/api/reimbursement/approvals';

export const reimbursementApprovalsApi = {
  list: () => api.get<PendingFilingApprovalPage>(approvalBase),
  // 审批头信息（轮次、职责、动作）与整单详情分开取：只读详情按审批实例定位，不暴露他人单据
  detail: (id: number) => api.get<PendingFilingApproval>(`${approvalBase}/${id}`),
  filing: (id: number) => api.get<DirectFiling>(`${approvalBase}/${id}/filing`),
  approve: (id: number, comment: string) =>
    api.post<PendingFilingApproval>(`${approvalBase}/${id}/approve`, { comment }),
  reject: (id: number, comment: string) =>
    api.post<PendingFilingApproval>(`${approvalBase}/${id}/reject`, { comment }),
};
