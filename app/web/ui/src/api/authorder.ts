import { api } from './client';

export interface CostCenterOption {
  code: string;
  name: string;
}

// 备用金申请（UC-01-01）：状态由备用金形式生命周期判定，审批结论单列（驳回后修订期间仍可回看上一轮）。
export type AdvanceApplicationStatus =
  | 'draft'
  | 'pending'
  | 'rejected'
  | 'awaitingFund'
  | 'disbursed'
  | 'settled'
  | 'abandoned';

export interface AdvanceApplicationOptions {
  employeeId: string;
  employeeName: string;
  receivingAccountNo: string | null;
  receivingAccountName: string | null;
  costCenters: CostCenterOption[];
  singleLimit: number | null;
  outstandingCountLimit: number | null;
  outstandingAmountLimit: number | null;
}

export interface AdvanceApplicationItem {
  id: number;
  purpose: string;
  costCenter: string;
  costCenterName: string | null;
  amount: number;
  currency: string;
  status: AdvanceApplicationStatus;
  statusLabel: string;
  receivingAccountNo: string | null;
  receivingAccountName: string | null;
  draftedAt: string | null;
  submittedAt: string | null;
  effectiveAt: string | null;
  approvalId: number | null;
  approvalOutcome: string | null;
  /** 审批意见：驳回后申请人据此修订（UC-01-01） */
  approvalComment: string | null;
  approvalDecidedAt: string | null;
}

export interface AdvanceApplicationPage {
  items: AdvanceApplicationItem[];
  total: number;
  page: number;
  size: number;
}

export interface AdvanceMaterialPayload {
  purpose: string;
  costCenter: string;
  amount: number;
}

// 审批工作台（UC-01-01 步骤 5–6）：任务驱动，只呈现本人名下在办任务（归属快照）；
// 动作由任务类型声明（actions），界面据此渲染、不自行推断。
export interface TaskAction {
  action: string;
  label: string;
  commentRequired: boolean;
}

export interface PendingApprovalItem {
  id: number;
  applicantId: string;
  applicantName: string | null;
  purpose: string | null;
  costCenter: string;
  costCenterName: string | null;
  amount: number;
  currency: string | null;
  // 提交轮次与提交时间取流程实例的提交时快照（workflow-integration §1）
  roundNo: number | null;
  dutyCode: string;
  dutyLabel: string;
  submittedAt: string | null;
  outcome: string;
  taskId: number | null;
  actions: TaskAction[];
}

export interface PendingApprovalPage {
  items: PendingApprovalItem[];
  total: number;
}

const advanceBase = '/api/authorder/advance-applications';

const advanceItemPath = (id: number) => `${advanceBase}/${id}`;

// 本人办理（REV-EXP-13）：非本人申请后端按「不存在」处理，页面不提供代办入口。
export const advanceApplicationsApi = {
  list: ({ page, size }: { page: number; size: number }) => {
    const params = new URLSearchParams({ page: String(page), size: String(size) });
    return api.get<AdvanceApplicationPage>(`${advanceBase}?${params.toString()}`);
  },
  options: () => api.get<AdvanceApplicationOptions>(`${advanceBase}/options`),
  create: (payload: AdvanceMaterialPayload) => api.post<AdvanceApplicationItem>(advanceBase, payload),
  // 修改草稿：整单替换材料，方案身份不变（V1）
  update: (id: number, payload: AdvanceMaterialPayload) =>
    api.put<AdvanceApplicationItem>(advanceItemPath(id), payload),
  // 提交受理：额度与预算门禁通过后冻结方案并建立审批待办（步骤 3–4、V5）
  submit: (id: number) => api.post<AdvanceApplicationItem>(`${advanceItemPath(id)}/submit`),
  // 驳回后修订：复制业务内容建立新方案，旧方案与旧流程保留（V3）
  revise: (id: number, payload: AdvanceMaterialPayload) =>
    api.post<AdvanceApplicationItem>(`${advanceItemPath(id)}/revise`, payload),
  // 作废草稿：留痕放弃，不可再提交（V2）
  abandon: (id: number, reason: string) =>
    api.post<AdvanceApplicationItem>(`${advanceItemPath(id)}/abandon`, { reason }),
};

const approvalBase = '/api/authorder/advance-approvals';

// 审批只接受原样全额批准或驳回，不再接收核准金额（UC-01-01 §7）。
export const advanceApprovalsApi = {
  list: () => api.get<PendingApprovalPage>(approvalBase),
  detail: (id: number) => api.get<PendingApprovalItem>(`${approvalBase}/${id}`),
  approve: (id: number, comment: string) =>
    api.post<PendingApprovalItem>(`${approvalBase}/${id}/approve`, { comment }),
  reject: (id: number, comment: string) =>
    api.post<PendingApprovalItem>(`${approvalBase}/${id}/reject`, { comment }),
};

// 备用金结清（UC-01-03）：方向与金额以实际往来余额为依据；
// 退款由本人声明已办理，补付与平账由报销认账转入。
export type SettlementDirection = 'refund' | 'supplement' | 'square';

export type SettlementStatus = 'disbursed' | 'settled';

export type RefundStatus = 'pending' | 'declared' | 'matched';

export interface AdvanceSettlementItem {
  applicationId: number;
  applicantEmployeeId: string | null;
  applicantName: string | null;
  purpose: string | null;
  costCenter: string | null;
  costCenterName: string | null;
  amount: number | null;
  currency: string | null;
  balance: number | null;
  direction: SettlementDirection;
  directionLabel: string;
  status: SettlementStatus;
  statusLabel: string;
  receivingAccountNo: string | null;
  receivingAccountName: string | null;
  refundArrangementId: number | null;
  refundAmount: number | null;
  refundStatus: RefundStatus | null;
  refundStatusLabel: string | null;
  refundDeclaredBy: string | null;
  refundDeclaredAt: string | null;
  supplementArrangementId: number | null;
  supplementAmount: number | null;
  supplementStatus: RefundStatus | null;
  supplementStatusLabel: string | null;
  owner: boolean;
  canInitiateRefund: boolean;
  canDeclareRefund: boolean;
}

export interface AdvanceSettlementPage {
  items: AdvanceSettlementItem[];
  total: number;
}

export interface SettlementOptions {
  companyName: string | null;
  companyAccountNo: string | null;
  currency: string | null;
  note: string | null;
}

const settlementBase = '/api/authorder/advance-settlements';

const settlementItemPath = (id: number) => `${settlementBase}/${id}`;

// 借款人的退款待办（UC-01-03 步骤 4–5、REV-EXP-56）：由任务表取数，金额与收款指引取该申请的退款安排。
export interface AdvanceRefundTaskItem {
  taskId: number;
  applicationId: number;
  applicantEmployeeId: string | null;
  applicantName: string | null;
  purpose: string | null;
  costCenter: string | null;
  costCenterName: string | null;
  amount: number | null;
  currency: string | null;
  companyName: string | null;
  companyAccountNo: string | null;
  requestedAt: string | null;
}

export interface AdvanceRefundTaskPage {
  items: AdvanceRefundTaskItem[];
  total: number;
}

export const advanceSettlementsApi = {
  // 持有代发起权限时后端返回全部借款，否则仅本人
  list: () => api.get<AdvanceSettlementPage>(settlementBase),
  options: () => api.get<SettlementOptions>(`${settlementBase}/options`),
  // 本人名下在办的退款待办：统一待办页据此展示「备用金退款待办理」
  refundTasks: () => api.get<AdvanceRefundTaskPage>(`${settlementBase}/refund-tasks`),
  initiateRefund: (id: number) => api.post<AdvanceSettlementItem>(`${settlementItemPath(id)}/refund`),
  // 退款办理声明须由借款员工本人发起
  declare: (id: number) =>
    api.post<AdvanceSettlementItem>(`${settlementItemPath(id)}/declare`),
};
