import { api } from './client';

export type EmployeeStatus = 'onjob' | 'resigned';

// 费用归属来自外部成本中心系统（REV-ORG-05）：code 是上游标识，name 只用于展示
export interface CostCenterRef {
  code: string;
  name: string;
}

export interface EmployeeItem {
  employeeId: string;
  name: string;
  accountNo: string | null;
  accountName: string | null;
  costCenters: CostCenterRef[];
  status: EmployeeStatus;
  boundAccountId: string | null;
}

export interface EmployeePage {
  items: EmployeeItem[];
  total: number;
  page: number;
  size: number;
}

export interface EmployeeListParams {
  page: number;
  size: number;
  employeeId?: string;
  name?: string;
  status?: EmployeeStatus;
}

export interface EmployeePayload {
  name: string;
  accountNo?: string;
  accountName?: string;
}

// 建档结果：同工号账号已联动开通并绑定该员工流程身份，临时密码只在此返回一次（REV-ORG-04、REV-ORG-07）；
// workflowIdentityBound=false 表示该员工已由其他账号代表，本次跳过绑定（UC-11-01 V8）
export interface CreatedEmployee {
  employee: EmployeeItem;
  temporaryPassword: string;
  workflowIdentityBound: boolean;
}

const employeePath = (employeeId: string) => `/api/organization/employees/${encodeURIComponent(employeeId)}`;

// 员工档案（UC-11-01/02）：建档联动开通同工号账号、一次性交付临时密码并绑定该员工流程身份；
// 手工开通账号的流程身份绑定归访问控制（UC-12-02 流程 E）。
export const employeesApi = {
  list: ({ page, size, employeeId, name, status }: EmployeeListParams) => {
    const params = new URLSearchParams({ page: String(page), size: String(size) });
    if (employeeId) {
      params.set('employeeId', employeeId);
    }
    if (name) {
      params.set('name', name);
    }
    if (status) {
      params.set('status', status);
    }
    return api.get<EmployeePage>(`/api/organization/employees?${params.toString()}`);
  },
  create: (employeeId: string, payload: EmployeePayload) =>
    api.post<CreatedEmployee>('/api/organization/employees', { employeeId, ...payload }),
  update: (employeeId: string, payload: EmployeePayload) =>
    api.post<EmployeeItem>(`${employeePath(employeeId)}/profile`, payload),
  // 离职联动终止绑定账号（UC-11-02 步骤 2）：返回本次终止的账号数
  resign: (employeeId: string) =>
    api.post<{ ok: boolean; terminatedAccounts: number }>(`${employeePath(employeeId)}/resign`),
};

// 流程职责配置（UC-11-05、REV-ORG-08）：职责码随版本声明，不再运行期增删；
// 指定只回答「谁来做」，不赋业务动作通行权。
export interface DutyItem {
  code: string;
  label: string;
  assigneeEmployeeId: string | null;
  assigneeName: string | null;
  assignedAt: string | null;
}

export interface DutyPage {
  items: DutyItem[];
  total: number;
}

export interface EmployeeCandidate {
  employeeId: string;
  name: string;
}

export interface EmployeeCandidatePage {
  items: EmployeeCandidate[];
  total: number;
}

export const dutiesApi = {
  list: () => api.get<DutyPage>('/api/organization/duties'),
  // 在职员工候选：按姓名模糊筛选，服务端限取前若干名
  candidates: (name?: string) => {
    const params = new URLSearchParams();
    if (name) {
      params.set('name', name);
    }
    const query = params.toString();
    return api.get<EmployeeCandidatePage>(
      `/api/organization/duties/employees${query ? `?${query}` : ''}`,
    );
  },
  // 指定或换派：同一员工重复指定幂等，在办任务不改派（UC-11-05 V1–V3）
  assign: (code: string, employeeId: string) =>
    api.put<DutyItem>(`/api/organization/duties/${encodeURIComponent(code)}`, { employeeId }),
};
