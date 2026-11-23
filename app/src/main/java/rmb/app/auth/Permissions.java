package rmb.app.auth;

// 应用权限点目录（Q2 裁决：resource = 领域模块名，action = 封闭动词表）。
// 端点注解、前端菜单、角色配置共用这一份码；新码只在此追加，
// 并由 domain/src/model 的 SeedAccessControl upgrade 同步登记到库。
// 权限点与库存目录的一致性由 AppPermissionCatalogTest 守护。
public final class Permissions {

    private Permissions() {
    }

    // 资源码：与领域模块名一致
    public static final String ACCESSCTL = "accessctl";
    public static final String AUTHORDER = "authorder";
    public static final String ORGANIZATION = "organization";
    public static final String REIMBURSEMENT = "reimbursement";
    public static final String FUNDEXECUTION = "fundexecution";
    public static final String EVIDENCE = "evidence";
    // 流程职责是组织模块内的独立能力，资源码与模块名不同（UC-11-05、REV-ORG-08）
    public static final String DUTY = "duty";

    // 访问控制（模块 12）
    public static final String CONFIGURE = "configure";
    public static final String MANAGE_ACCOUNT = "manageAccount";
    public static final String BIND_IDENTITY = "bindIdentity";

    // 组织与员工（模块 11，REV-ORG-03）
    public static final String MANAGE_EMPLOYEE = "manageEmployee";

    // 费用申请（模块 01，UC-01-02）
    public static final String REGISTER_DIRECT = "registerDirect";

    // 备用金申请与审批（模块 01，UC-01-01）：申请与审批分离，职责指定不代授权
    public static final String APPLY_ADVANCE = "applyAdvance";
    public static final String APPROVE_ADVANCE = "approveAdvance";

    // 备用金结清（模块 01，UC-01-03）：本人发起与财务代发起分开授权，声明仍由借款员工办理
    public static final String SETTLE_ADVANCE = "settleAdvance";
    public static final String SETTLE_ADVANCE_ANY = "settleAdvanceAny";

    // 直报填报（模块 02，UC-02-03、REV-EXP-46）：整单填报归报销，原登记直报事由不再绑菜单
    public static final String FILE_DIRECT = "fileDirect";

    // 备用金填报（模块 02，UC-02-02 步骤 1–4、V11）：引用已放款备用金申请整单填报，与直报填报分开授权
    public static final String FILE_ADVANCE = "fileAdvance";

    // 报销审批（模块 02，UC-02-02、REV-EXP-47）：与填报分离，按「财务审批」职责解析审批人
    public static final String APPROVE_FILING = "approveFiling";

    // 资金办理（模块 13，UC-01-01 步骤 7–8）：出纳承接待办理安排
    public static final String HANDLE_ARRANGEMENT = "handleArrangement";

    // 银行流水导入（模块 13，UC-13-01、REV-EXP-43）：与办理安排分开授权
    public static final String IMPORT_STATEMENTS = "importStatements";

    // 解除资金匹配（模块 13，UC-13-02 V7）：匹配被收付登记使用后不得解除，由领域校验
    public static final String RELEASE_MATCH = "releaseMatch";

    // 流程职责配置（模块 11，UC-11-05、REV-ORG-08）
    public static final String CONFIGURE_DUTY = "configureDuty";
}
