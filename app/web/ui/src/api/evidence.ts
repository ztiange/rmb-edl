import { api } from './client';

// 公司开票信息（UC-16-01 §3）：部署配置初始化的单法人登记资料，页面只读展示。
export interface CompanyInfo {
  configured: boolean;
  fullName: string | null;
  taxpayerNo: string | null;
}

export const companyInfoApi = {
  get: () => api.get<CompanyInfo>('/api/evidence/company'),
};
