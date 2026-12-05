import { api } from './client';

// 统一待办：清单只回答「现在有哪些任务要办」，详情回答「这件事是什么、能办什么」。
// 清单行只有任务壳事实；业务对象、详情与可办动作按 taskId 另外取。
export interface TaskItem {
  taskId: number;
  taskType: string;
  taskName: string;
  description: string | null;
  status: string;
  since: string | null;
  sourceKind: 'case' | 'process';
  targetType: string | null;
  targetId: number | null;
  declaration: string | null;
}

export interface TaskDetail {
  task: TaskItem;
  objectType: string | null;
  objectId: number | null;
  // 业务详情；按 objectType 解释（见 TaskDetailDrawer），读不到或无权限时为 null
  detail: unknown;
  blockedReason: string | null;
}

export interface TaskPage {
  items: TaskItem[];
  total: number;
}

export const tasksApi = {
  list: () => api.get<TaskPage>('/api/tasks'),
  detail: (taskId: number) => api.get<TaskDetail>(`/api/tasks/${taskId}`),
};
