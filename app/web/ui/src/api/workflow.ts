import { api } from './client';
import { advanceApprovalsApi, type PendingApprovalItem, type TaskAction } from './authorder';
import { reimbursementApprovalsApi, type PendingFilingApproval } from './reimbursement';

// 任务驱动审批工作台（UC-11-05 V1、WF-R6）：统一呈现本人名下在办的两类审批任务。
// 待办归属由后端读流程启动时快照的任务表得出，改派职责不移动在办任务；
// 动作由任务类型声明（actions），界面据此渲染、不自行推断，办理仍受业务权限约束。
export type { TaskAction };

export type ApprovalKind = 'advance' | 'reimbursement';

export interface ApprovalTask {
  key: string;
  kind: ApprovalKind;
  // 流程实例 id：批准/驳回端点以此为键（与任务 id 区分）
  id: number;
  taskId: number | null;
  taskName: string;
  applicantId: string;
  applicantName: string | null;
  purpose: string | null;
  costCenterName: string | null;
  amount: number;
  currency: string | null;
  roundNo: number | null;
  dutyLabel: string;
  submittedAt: string | null;
  actions: TaskAction[];
}

function fromAdvance(item: PendingApprovalItem): ApprovalTask {
  return {
    key: `advance:${item.id}`,
    kind: 'advance',
    id: item.id,
    taskId: item.taskId,
    taskName: '备用金申请审批',
    applicantId: item.applicantId,
    applicantName: item.applicantName,
    purpose: item.purpose,
    costCenterName: item.costCenterName,
    amount: item.amount,
    currency: item.currency,
    roundNo: item.roundNo,
    dutyLabel: item.dutyLabel,
    submittedAt: item.submittedAt,
    actions: item.actions,
  };
}

function fromReimbursement(item: PendingFilingApproval): ApprovalTask {
  return {
    key: `reimbursement:${item.id}`,
    kind: 'reimbursement',
    id: item.id,
    taskId: item.taskId,
    taskName: '报销审批',
    applicantId: item.applicantId,
    applicantName: item.applicantName,
    purpose: item.purpose,
    costCenterName: item.costCenterName,
    amount: item.amount,
    currency: item.currency,
    roundNo: item.roundNo,
    dutyLabel: item.dutyLabel,
    submittedAt: item.submittedAt,
    actions: item.actions,
  };
}

const EMPTY = { items: [] as never[], total: 0 };

// 只取当前账号有权办理的流程类型，避免对无权端点发起请求而触发 403
export async function fetchApprovalTasks(enabled: {
  advance: boolean;
  reimbursement: boolean;
}): Promise<ApprovalTask[]> {
  const [advance, reimbursement] = await Promise.all([
    enabled.advance ? advanceApprovalsApi.list() : Promise.resolve(EMPTY),
    enabled.reimbursement ? reimbursementApprovalsApi.list() : Promise.resolve(EMPTY),
  ]);
  const tasks = [
    ...(advance.items as PendingApprovalItem[]).map(fromAdvance),
    ...(reimbursement.items as PendingFilingApproval[]).map(fromReimbursement),
  ];
  tasks.sort((a, b) => (a.submittedAt ?? '').localeCompare(b.submittedAt ?? ''));
  return tasks;
}

export function decideApprovalTask(
  kind: ApprovalKind,
  id: number,
  action: string,
  comment: string,
): Promise<unknown> {
  if (kind === 'advance') {
    return action === 'approve'
      ? advanceApprovalsApi.approve(id, comment)
      : advanceApprovalsApi.reject(id, comment);
  }
  return action === 'approve'
    ? reimbursementApprovalsApi.approve(id, comment)
    : reimbursementApprovalsApi.reject(id, comment);
}

// 员工侧待办（UC-01-01 步骤 1、V2、V3；UC-02-02/UC-02-03 草稿与驳回）：
// 与审批、资金、退款同一待办页展示，取数以任务表为准（REV-EXP-53）。
export type EmployeeTodoObject = 'advanceApplication' | 'directFiling' | 'advanceFiling' | 'advanceBalance';

export interface EmployeeTodoItem {
  taskId: number;
  taskType: string;
  objectType: EmployeeTodoObject;
  objectId: number;
  title: string | null;
  status: string;
  statusLabel: string;
  amount: number | null;
  currency: string | null;
  since: string | null;
}

export interface EmployeeTodoPage {
  items: EmployeeTodoItem[];
  total: number;
  employeeId: string;
}

export const employeeTodosApi = {
  list: () => api.get<EmployeeTodoPage>('/api/todo/employee'),
};
