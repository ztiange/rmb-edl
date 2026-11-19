import { api } from './client';

export type AccountStatus = 'passwordChangeRequired' | 'active' | 'inactive';

export interface AccountItem {
  accountId: string;
  status: AccountStatus;
}

export interface AccountPage {
  items: AccountItem[];
  total: number;
  page: number;
  size: number;
}

export interface ListParams {
  page: number;
  size: number;
  accountId?: string;
}

export const accountsApi = {
  list: ({ page, size, accountId }: ListParams) => {
    const params = new URLSearchParams({ page: String(page), size: String(size) });
    if (accountId) {
      params.set('accountId', accountId);
    }
    return api.get<AccountPage>(`/api/accessctl/accounts?${params.toString()}`);
  },
  provision: (accountId: string) =>
    api.post<{ accountId: string; status: AccountStatus }>('/api/accessctl/accounts', { accountId }),
  resetPassword: (accountId: string, temporaryPassword: string) =>
    api.post<{ ok: boolean; status: AccountStatus }>(
      `/api/accessctl/accounts/${encodeURIComponent(accountId)}/reset-password`,
      { temporaryPassword },
    ),
  disable: (accountId: string) =>
    api.post<{ ok: boolean; status: AccountStatus }>(
      `/api/accessctl/accounts/${encodeURIComponent(accountId)}/disable`,
    ),
  enable: (accountId: string) =>
    api.post<{ ok: boolean; status: AccountStatus }>(
      `/api/accessctl/accounts/${encodeURIComponent(accountId)}/enable`,
    ),
};
