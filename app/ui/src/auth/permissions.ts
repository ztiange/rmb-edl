// 权限点与导航声明的单一来源：菜单、路由守卫、按钮显隐都从这里派生，
// 避免菜单数组与路由表各写一份、权限码散落在页面里。
export interface Permission {
  readonly resource: string;
  readonly action: string;
}

export const PERM = {
  manageAccount: { resource: 'accessctl', action: 'manageAccount' },
  configureAccess: { resource: 'accessctl', action: 'configure' },
  bindIdentity: { resource: 'accessctl', action: 'bindIdentity' },
  manageEmployee: { resource: 'organization', action: 'manageEmployee' },
  // 员工自助登记直报事由（UC-01-02），不涉审批与放款
  registerDirect: { resource: 'authorder', action: 'registerDirect' },
} as const satisfies Record<string, Permission>;

// 与后端 RbacService.isAllowed(resource, action) 的入参一致，权限码只在前端拼接。
export function permCode(permission: Permission): string {
  return `${permission.resource}:${permission.action}`;
}

export interface NavRoute {
  path: string;
  name: string;
  // null 表示无门槛（首页等）；有值则由路由守卫与菜单共用同一判定。
  permission: Permission | null;
}

export const NAV_ROUTES: readonly NavRoute[] = [
  { path: '/', name: '首页', permission: null },
  { path: '/authorder/direct-applications', name: '直报事由登记', permission: PERM.registerDirect },
  { path: '/organization/employees', name: '员工管理', permission: PERM.manageEmployee },
  { path: '/accessctl/roles', name: '角色与授权', permission: PERM.configureAccess },
  { path: '/accessctl/accounts', name: '账号管理', permission: PERM.manageAccount },
];
