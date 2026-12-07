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
  // 备用金填报（UC-02-02 步骤 1–4、V11）：引用已放款备用金申请整单填报，与直报填报分开授权
  fileAdvance: { resource: 'reimbursement', action: 'fileAdvance' },
  // 报销审批（UC-02-02、REV-EXP-47）：按「财务审批」职责呈现待办，审批与填报分开授权
  approveFiling: { resource: 'reimbursement', action: 'approveFiling' },
  // 备用金申请（UC-01-01）：申请、审批、出纳待办理与流程职责配置各自独立授权；
  // 职责指定只回答「谁来做」，不赋业务通行权（REV-ORG-08）
  applyAdvance: { resource: 'authorder', action: 'applyAdvance' },
  approveAdvance: { resource: 'authorder', action: 'approveAdvance' },
  // 备用金结清（UC-01-03）：本人发起；持有 settleAdvanceAny 的财务在页面内可看全部并代发起
  settleAdvance: { resource: 'authorder', action: 'settleAdvance' },
  settleAdvanceAny: { resource: 'authorder', action: 'settleAdvanceAny' },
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
  // null 表示无门槛（首页等）；单个权限点须持有；数组表示持有其一即可（统一审批工作台）。
  permission: Permission | readonly Permission[] | null;
}

// 菜单分组：承担一个业务模块的多个页面（如备用金的申请/填报/结清）。
// 分组自身不是页面，path 只作菜单键与展开选中状态，可见性由可见子项决定。
export interface NavGroup {
  path: string;
  name: string;
  children: readonly NavRoute[];
}

export type NavNode = NavRoute | NavGroup;

// 菜单按业务模块组织：一级为主菜单，二级为模块内的页面。
// 只有一个页面的模块直接作为一级菜单项，不额外套一层无意义的分组。
export const NAV_ROUTES: readonly NavNode[] = [
  // 统一待办入口：审批、资金办理与资金匹配同一页面；无相关权限的账号落在空态说明
  { path: '/', name: '待办', permission: null },
  // 助手接入：登录即可，令牌只属于本人；没有权限点，也不构成管理入口
  { path: '/agent-access', name: '助手接入', permission: null },
  { path: '/reimbursement/direct-filings', name: '直报', permission: PERM.fileDirect },
  {
    path: '/advance',
    name: '备用金',
    children: [
      { path: '/authorder/advance-applications', name: '申请', permission: PERM.applyAdvance },
      { path: '/reimbursement/advance-filings', name: '填报', permission: PERM.fileAdvance },
      { path: '/authorder/advance-settlements', name: '结清', permission: PERM.settleAdvance },
    ],
  },
  {
    path: '/fundexecution',
    name: '资金执行',
    children: [
      { path: '/fundexecution/arrangements', name: '资金办理', permission: PERM.handleArrangement },
      { path: '/fundexecution/statement-import', name: '流水导入', permission: PERM.importStatements },
    ],
  },
  {
    path: '/organization',
    name: '组织与员工',
    children: [
      // 公司开票信息是登录用户都需要的只读事实（开票填写与收票核对），不挂管理权限
      { path: '/organization/company', name: '公司开票信息', permission: null },
      { path: '/organization/employees', name: '员工管理', permission: PERM.manageEmployee },
      { path: '/organization/duties', name: '流程职责配置', permission: PERM.configureDuty },
    ],
  },
  {
    path: '/accessctl',
    name: '访问控制',
    children: [
      { path: '/accessctl/roles', name: '角色与授权', permission: PERM.configureAccess },
      { path: '/accessctl/accounts', name: '账号管理', permission: PERM.manageAccount },
    ],
  },
];

// 路由表只由叶子页面派生：菜单分组没有对应页面，不能参与路由与权限守卫。
export const NAV_PAGES: readonly NavRoute[] = NAV_ROUTES.flatMap((node) =>
  'children' in node ? node.children : [node],
);
