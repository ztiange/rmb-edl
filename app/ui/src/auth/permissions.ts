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
  // 直报填报（UC-02-03、REV-EXP-46）：申请信息、消费与票据同单填报并一次提交；
  // 权限归属消费与报销，不再沿用旧「直报事由登记」
  fileDirect: { resource: 'reimbursement', action: 'fileDirect' },
  // 报销审批（UC-02-02、REV-EXP-47）：按「财务审批」职责呈现待办，审批与填报分开授权
  approveFiling: { resource: 'reimbursement', action: 'approveFiling' },
  // 备用金申请（UC-01-01）：申请、审批、出纳待办理与流程职责配置各自独立授权；
  // 职责指定只回答「谁来做」，不赋业务通行权（REV-ORG-08）
  applyAdvance: { resource: 'authorder', action: 'applyAdvance' },
  approveAdvance: { resource: 'authorder', action: 'approveAdvance' },
  handleArrangement: { resource: 'fundexecution', action: 'handleArrangement' },
  // 银行流水导入（UC-13-01）：与办理安排分开授权（REV-EXP-43）
  importStatements: { resource: 'fundexecution', action: 'importStatements' },
  // 解除资金匹配（UC-13-02 V7）：匹配被收付登记使用后不得解除，由后端领域校验
  releaseMatch: { resource: 'fundexecution', action: 'releaseMatch' },
  configureDuty: { resource: 'duty', action: 'configureDuty' },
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
  { path: '/reimbursement/direct-filings', name: '直报填报', permission: PERM.fileDirect },
  { path: '/reimbursement/approvals', name: '报销审批', permission: PERM.approveFiling },
  { path: '/authorder/advance-applications', name: '备用金申请', permission: PERM.applyAdvance },
  { path: '/authorder/approvals', name: '审批工作台', permission: PERM.approveAdvance },
  { path: '/fundexecution/arrangements', name: '资金办理', permission: PERM.handleArrangement },
  { path: '/fundexecution/statement-import', name: '流水导入', permission: PERM.importStatements },
  { path: '/organization/employees', name: '员工管理', permission: PERM.manageEmployee },
  { path: '/organization/duties', name: '流程职责配置', permission: PERM.configureDuty },
  { path: '/accessctl/roles', name: '角色与授权', permission: PERM.configureAccess },
  { path: '/accessctl/accounts', name: '账号管理', permission: PERM.manageAccount },
];
