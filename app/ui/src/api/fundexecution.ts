import { api } from './client';

// 待办理资金安排（步骤 5，UC-01-01 步骤 7、UC-13-02 列表）：
// 备用金申请生效后自动形成放款安排，出纳承接办理；本步骤只读呈现，办理声明与放款登记在后续步骤开通。
export interface PendingArrangementItem {
  id: number;
  sourceId: number | null;
  sourceType: string | null;
  sourceDescription: string | null;
  fundDirection: string | null;
  fundDirectionLabel: string | null;
  counterpartyAccount: string | null;
  amount: number | null;
  currency: string | null;
  matchingDate: string | null;
}

export interface PendingArrangementPage {
  items: PendingArrangementItem[];
  total: number;
}

export const pendingArrangementsApi = {
  list: () => api.get<PendingArrangementPage>('/api/fundexecution/arrangements/pending'),
};
