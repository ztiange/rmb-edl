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

export type RoleStatus = 'active' | 'disabled';
export type GrantStatus = 'active' | 'disabled';

export interface RoleItem {
  code: string;
  name: string;
  status: RoleStatus;
}

export interface RolePage {
  items: RoleItem[];
  total: number;
  page: number;
  size: number;
}

export interface GrantItem {
  resourceCode: string;
  resourceName: string;
  actionCode: string;
  actionName: string;
  status: GrantStatus;
}

export interface RoleDetail extends RoleItem {
  grants: GrantItem[];
  members: string[];
}

export interface CatalogAction {
  code: string;
  name: string;
}

export interface CatalogResource {
  code: string;
  name: string;
  actions: CatalogAction[];
}

const rolePath = (code: string) => `/api/accessctl/roles/${encodeURIComponent(code)}`;

export const rolesApi = {
  list: ({ page, size, info }: { page: number; size: number; info?: string }) => {
    const params = new URLSearchParams({ page: String(page), size: String(size) });
    if (info) {
      params.set('info', info);
    }
    return api.get<RolePage>(`/api/accessctl/roles?${params.toString()}`);
  },
  create: (code: string, name: string) =>
    api.post<{ code: string; status: RoleStatus }>('/api/accessctl/roles', { code, name }),
  detail: (code: string) => api.get<RoleDetail>(rolePath(code)),
  disable: (code: string) =>
    api.post<{ ok: boolean; status: RoleStatus }>(`${rolePath(code)}/disable`),
  enable: (code: string) => api.post<{ ok: boolean; status: RoleStatus }>(`${rolePath(code)}/enable`),
  grant: (code: string, resourceCode: string, actionCode: string) =>
    api.post<{ ok: boolean }>(`${rolePath(code)}/grants`, { resourceCode, actionCode }),
  disableGrant: (code: string, resourceCode: string, actionCode: string) =>
    api.post<{ ok: boolean }>(
      `${rolePath(code)}/grants/${encodeURIComponent(resourceCode)}/${encodeURIComponent(actionCode)}/disable`,
    ),
  revokeGrant: (code: string, resourceCode: string, actionCode: string) =>
    api.del<{ ok: boolean }>(
      `${rolePath(code)}/grants/${encodeURIComponent(resourceCode)}/${encodeURIComponent(actionCode)}`,
    ),
  addMember: (code: string, accountId: string) =>
    api.post<{ ok: boolean }>(`${rolePath(code)}/members`, { accountId }),
  removeMember: (code: string, accountId: string) =>
    api.del<{ ok: boolean }>(`${rolePath(code)}/members/${encodeURIComponent(accountId)}`),
};

export const catalogApi = {
  get: () => api.get<{ resources: CatalogResource[] }>('/api/accessctl/catalog'),
};
