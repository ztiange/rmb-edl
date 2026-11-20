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

// 银行流水批量导入（步骤 6，UC-13-01）：上传 → 逐行预览分类 → 整批入库或整批拒绝 → 批次可查。
// 分类口径与后端一致：newRow 可入库、duplicate 重复不新增、error 异常导致整批拒绝。
export interface StatementPreviewRow {
  rowNo: number | null;
  bankRef: string | null;
  occurredAt: string | null;
  amount: number | null;
  currency: string | null;
  fundDirection: string | null;
  fundDirectionLabel: string | null;
  kind: string | null;
  kindLabel: string | null;
  reason: string | null;
}

export interface StatementPreview {
  accountNo: string;
  accountName: string | null;
  headerRowNo: number;
  total: number;
  newCount: number;
  duplicateCount: number;
  errorCount: number;
  items: StatementPreviewRow[];
}

export interface StatementBatch {
  id: number;
  fileName: string;
  accountNo: string;
  importedBy: string;
  importedAt: string;
  result: string;
  resultLabel: string;
  newCount: number;
  duplicateCount: number;
  errorCount: number;
  errorMessage: string | null;
  statementCount: number;
}

export interface StatementBatchPage {
  items: StatementBatch[];
  total: number;
}

export const statementImportApi = {
  preview: (file: File) => api.postForm<StatementPreview>('/api/fundexecution/statements/preview', fileForm(file)),
  importFile: (file: File) => api.postForm<StatementBatch>('/api/fundexecution/statements/import', fileForm(file)),
  batches: () => api.get<StatementBatchPage>('/api/fundexecution/statements/batches'),
};

function fileForm(file: File): FormData {
  const form = new FormData();
  form.append('file', file);
  return form;
}
