import { api } from './client';

// 直报形式费用申请单（UC-01-02）：生效即定格，另开零余额往来账户；
// 草稿可整体修改或作废，作废后不可再提交。审批与放款不在本用例内。
export type DirectApplicationStatus = 'draft' | 'effective' | 'abandoned';

export interface CostCenterOption {
  code: string;
  name: string;
}

// 表单前置信息：收款账户取自员工档案快照（REV-EXP-28），费用归属候选取自外部成本中心系统（REV-ORG-05）
export interface DirectApplicationOptions {
  employeeId: string;
  employeeName: string;
  receivingAccountNo: string | null;
  receivingAccountName: string | null;
  costCenters: CostCenterOption[];
}

export interface DirectApplicationItem {
  id: number;
  purpose: string;
  costCenter: string;
  costCenterName: string;
  status: DirectApplicationStatus;
  receivingAccountNo: string | null;
  receivingAccountName: string | null;
  draftedAt: string;
  effectiveAt: string | null;
  abandonedBy: string | null;
  abandonedAt: string | null;
  abandonReason: string | null;
}

export interface DirectApplicationPage {
  items: DirectApplicationItem[];
  total: number;
  page: number;
  size: number;
}

export interface DirectApplicationPayload {
  purpose: string;
  costCenter: string;
}

const basePath = '/api/authorder/direct-applications';

const itemPath = (id: number) => `${basePath}/${id}`;

// 本人办理（REV-EXP-13）：列表与详情只返回当前账号流程身份对应的员工申请，
// 非本人申请后端按「不存在」处理，页面不提供代办入口。
export const directApplicationsApi = {
  list: ({ page, size }: { page: number; size: number }) => {
    const params = new URLSearchParams({ page: String(page), size: String(size) });
    return api.get<DirectApplicationPage>(`${basePath}?${params.toString()}`);
  },
  options: () => api.get<DirectApplicationOptions>(`${basePath}/options`),
  create: (payload: DirectApplicationPayload) => api.post<DirectApplicationItem>(basePath, payload),
  // 修改草稿：整单替换材料，方案身份不变（V1）
  update: (id: number, payload: DirectApplicationPayload) =>
    api.put<DirectApplicationItem>(itemPath(id), payload),
  // 提交登记：直报直接生效并开立往来账户，不建审批流程（步骤 3–4）
  submit: (id: number) => api.post<DirectApplicationItem>(`${itemPath(id)}/submit`),
  // 作废草稿：留痕放弃登记，终态不可再提交（V2）
  abandon: (id: number, reason: string) =>
    api.post<DirectApplicationItem>(`${itemPath(id)}/abandon`, { reason }),
};
