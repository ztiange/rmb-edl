package rmb.agent.channel;

import java.util.List;

// 助手读侧的事实形状：只给判断要用的事实码与数值，不带页面文案、分页总数与页面组件状态。
// 金额一律十进制字符串 + 币种（避免浮点与科学计数法），时间一律 ISO-8601 UTC。
public final class Facts {

    private Facts() {
    }

    // confirmation 是通道自己的事实（direct / in-chat / page）：落锤怎么确认看它，不看 scopes。
    public record Me(String accountId, String employeeId, String employeeName, List<String> scopes,
            String agentSessionId, String tokenExpiresAt, String confirmation, String asOf) {
    }

    // 可办动作：由服务端按「状态机 ∧ 权限 ∧ 职责」算出，助手不自行推导（D4/D9）。
    // requiresConfirmation 的动作属于「替员工落锤」，正式环境须由员工在页面确认。
    public record Action(String action, String label, boolean requiresConfirmation) {
    }

    // 当前可办动作；没有可办动作时 blockedReason 说明卡在哪一步，而不是留空让助手猜。
    public record Actions(List<Action> actions, String blockedReason) {

        public static Actions none(String blockedReason) {
            return new Actions(List.of(), blockedReason);
        }
    }

    public record CostCenter(String code, String name) {
    }

    // balance 是往来余额的读回值（放款后为正=员工欠公司；未开户时为空）。派生事实只由服务端给，
    // 助手不得用「申请金额 − 已报销」自行推算（D5/D10，UC-01-03 §7）。
    public record Application(Long id, String purpose, String costCenter, String costCenterName,
            String amount, String currency, String balance, String status,
            String receivingAccountNo, String receivingAccountName,
            String draftedAt, String submittedAt, String effectiveAt,
            Long approvalId, String approvalOutcome, String approvalComment, String approvalDecidedAt,
            Actions actions) {
    }

    public record ApplicationList(String asOf, int page, int size, boolean hasMore,
            List<Application> items) {
    }

    public record ApplicationDetail(String asOf, Application application) {
    }

    public record Options(String asOf, String employeeId, String employeeName,
            String receivingAccountNo, String receivingAccountName, List<CostCenter> costCenters,
            String singleLimit, Integer outstandingCountLimit, String outstandingAmountLimit) {
    }

    // 审批待办：金额与事由取流程启动时的快照（wf §1），不回查单据当前值。
    public record Approval(Long id, String applicantId, String applicantName, String purpose,
            String costCenter, String costCenterName, String amount, String currency, Integer roundNo,
            String dutyCode, String submittedAt, String outcome, String decisionComment, String decidedAt,
            Actions actions) {
    }

    public record ApprovalDetail(String asOf, Approval approval) {
    }

    // 资金安排：声明与匹配都只登记事实，不判定到账。
    public record Arrangement(Long id, Long sourceId, String sourceType, String sourceDescription,
            String fundDirection, String counterpartyAccount, String amount, String currency,
            String matchingDate, String status, String declaredBy, String declaredAt, Actions actions) {
    }

    public record ArrangementDetail(String asOf, Arrangement arrangement) {
    }

    public record Statement(Long id, String bankRef, String counterpartyAccount, String counterpartyName,
            String amount, String currency, String fundDirection, String occurredAt) {
    }

    public record StatementList(String asOf, List<Statement> items) {
    }

    public record Match(Long id, Long arrangementId, String netAmount, String currency,
            List<Statement> statements, String matchedBy, String matchedAt, Actions actions) {
    }

    public record MatchList(String asOf, List<Match> items) {
    }

    // 备用金退款待办（UC-01-03 步骤 4–5、REV-EXP-56）：金额与公司收款资料取该申请的退款安排；
    // 声明「已办理」后待办结束、安排转入出纳核对到账。
    public record RefundSettlement(Long applicationId, String applicantName, String applicantEmployeeId,
            String purpose, String costCenter, String costCenterName, String amount, String currency,
            String companyName, String companyAccountNo, String requestedAt, Actions actions) {
    }

    public record RefundSettlementDetail(String asOf, RefundSettlement settlement) {
    }

    // 统一待办：清单只读任务壳，一条任务一行；业务金额、可办动作与业务状态都在详情里。
    // sourceKind 区分流程任务与 Case 任务；targetType/targetId 是任务声明时的业务目标，
    // declaration 是 Case 任务声明名（流程任务为空）。
    public record TaskItem(Long taskId, String taskType, String taskName, String description, String status,
            String since, String sourceKind, String targetType, Long targetId, String declaration) {
    }

    public record TaskList(String asOf, List<TaskItem> items) {
    }

    // 任务详情：objectType/objectId 指明办理对象（决定后续写端点），detail 是该对象的事实并自带可办动作。
    // 无权限或该任务类型尚无详情适配时 detail 为空，blockedReason 说明卡在哪一步。
    public record TaskDetail(String asOf, TaskItem task, String objectType, Long objectId, Object detail,
            String blockedReason) {
    }

    // ---- 直报填报（UC-02-03）----
    public record InvoiceRef(Long id, String invoiceNo, String invoiceCode) {
    }

    public record FilingLine(Long id, Long entryId, String occurredAt, String amount, String currency,
            String scene, String expenseType, String paymentMethod, String reimburseAmount,
            List<InvoiceRef> invoices) {
    }

    // 直报填报事实：一次填报同时承载事由、归属、消费明细与票据；提交后申请、开户与报销单同成败。
    public record Filing(Long id, String purpose, String costCenter, String costCenterName, String status,
            Integer roundNo, String currency, String receivingAccountNo, String receivingAccountName,
            String reimburseTotal, Integer lineCount, String submittedAt, String effectiveAt,
            String rejectedAt, String rejectReason, String abandonedAt, String abandonReason,
            List<InvoiceRef> selectedInvoices, List<InvoiceRef> unpairedInvoices,
            List<FilingLine> lines, Actions actions) {
    }

    public record FilingList(String asOf, int page, int size, boolean hasMore, List<Filing> items) {
    }

    public record FilingDetail(String asOf, Filing filing) {
    }

    public record FilingOptions(String asOf, String employeeId, String employeeName,
            String receivingAccountNo, String receivingAccountName, List<CostCenter> costCenters,
            String companyName, String companyTaxpayerNo) {
    }

    // 单内消费明细；filingId 是所属报销单，used 表示已在本单成行
    public record Entry(Long id, Long filingId, String occurredAt, String amount, String currency, String scene,
            String expenseType, String paymentMethod, boolean used, Actions actions) {
    }

    public record EntryList(String asOf, List<Entry> items) {
    }

    // 可被填报引用的票据；status 为 admitted / rejected / received
    public record Invoice(Long id, String invoiceNo, String invoiceCode, String issuedAt, String faceAmount,
            String faceCurrency, String status, boolean occupied, String rejectionReason, Actions actions) {
    }

    public record InvoiceList(String asOf, List<Invoice> items) {
    }

    // ---- 发票记录批量导入（UC-16-01 V7、REV-EXP-59）----
    // kind 为 newRow / duplicate / error；试算只分类不回写。
    public record InvoicePreviewRow(Integer rowNo, String invoiceNo, String invoiceCode, String issuedAt,
            String amount, String kind, String reason) {
    }

    public record InvoiceBatchPreview(String asOf, String fileName, int headerRowNo, int total, int newCount,
            int duplicateCount, int errorCount, List<InvoicePreviewRow> items) {
    }

    public record InvoiceBatch(Long id, String fileName, String operator, String importedAt, String result,
            int newCount, int duplicateCount, int errorCount, String errorMessage) {
    }

    public record InvoiceBatchList(String asOf, List<InvoiceBatch> items) {
    }

    // ---- 备用金填报（UC-02-02）----
    // 可关联的备用金申请：已放款且未经济结清，余额供分次报销判断
    public record AdvanceFilingOption(Long id, String purpose, String costCenter, String costCenterName,
            String amount, String currency, String receivingAccountNo, String receivingAccountName,
            String balance, Long activeOrderId) {
    }

    public record AdvanceFilingOptions(String asOf, String employeeId, String employeeName, String companyName,
            String companyTaxpayerNo, List<AdvanceFilingOption> applications) {
    }

    public record AdvanceFilingList(String asOf, int page, int size, boolean hasMore, List<Filing> items) {
    }

    // ---- 银行流水导入（UC-13-01）----
    public record StatementRow(Integer rowNo, String bankRef, String occurredAt, String amount, String currency,
            String fundDirection, String kind, String reason) {
    }

    public record StatementPreview(String asOf, String fileName, String accountNo, String accountName,
            int headerRowNo, int total, int newCount, int duplicateCount, int errorCount, List<StatementRow> items) {
    }

    public record StatementBatch(Long id, String fileName, String accountNo, String importedBy, String importedAt,
            String result, int newCount, int duplicateCount, int errorCount, String errorMessage,
            int statementCount) {
    }

    public record StatementBatchList(String asOf, List<StatementBatch> items) {
    }

    // ---- 公司登记（UC-16-01 §3）----
    // 员工开票前要填的抬头与税号：不是个人数据，登录且持只读令牌即可查。
    public record Company(String asOf, boolean configured, String fullName, String taxpayerNo) {
    }
}
