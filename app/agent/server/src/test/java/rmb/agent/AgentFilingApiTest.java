package rmb.agent;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.Date;
import java.util.Set;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import rmb.app.core.token.AgentTokenService;
import rmb.domain.Money;
import rmb.domain.accessctl.AccessCatalogService;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.external.CostCenterFixtureDAO;
import rmb.domain.external.BudgetFixtureDAO;
import rmb.domain.external.EmployeeCostCenterAssignmentFixtureDAO;
import rmb.domain.external.QuotaRuleFixtureDAO;
import rmb.domain.organization.DutyAssignmentDAO;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.organization.EmployeeService;
import rmb.domain.reimbursement.ExpenseEntry;
import rmb.domain.evidence.Invoice;
import rmb.domain.evidence.InvoiceDAO;
import rmb.domain.reimbursement.integration.InvoiceReceiptService;
import rmb.domain.external.TaxVerifyFixtureDAO;
import rmb.domain.reimbursement.integration.ExpenseEntryService;

/**
 * 助手通道的直报填报（UC-02-03）。
 *
 * 覆盖「建草稿 → 整单保存 → 提交」与「作废」，以及两条边界：
 * 明细为空不能提交、他人填报按不存在处理。
 * 提交之后的报销审批也走任务驱动：审批人从 /work 领到 reimbursementApproval，经 /filing-approvals 批准或驳回。
 * 消费主张由测试直接经领域服务登记——登记与收票不在助手通道内。
 */
@SpringBootTest(classes = AgentApplication.class, properties = {
        "db.url=jdbc:hsqldb:mem=rmb-agent-filing;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.channel=agent",
        "app.audit.file=target/agent-audit-filing.jsonl",
        "app.dev.seed=false",
        "rmb.agent.dev-direct-confirm=true"
})
@Transactional
class AgentFilingApiTest {

    private static final String BEARER = "Authorization";
    private static final String COST_CENTER = "CC-FILING-1";
    private static final String TEMP_PASSWORD = "TempPass#123";
    private static final String FINAL_PASSWORD = "FinalPass#123";

    @Autowired
    private WebApplicationContext webContext;

    @Autowired
    private AgentTokenService tokenService;

    @Autowired
    private AccountDAO accountDAO;

    @Autowired
    private EmployeeService employeeService;

    @Autowired
    private EmployeeDAO employeeDAO;

    @Autowired
    private AccessCatalogService catalogService;

    @Autowired
    private DutyAssignmentDAO dutyDAO;

    @Autowired
    private CostCenterFixtureDAO costCenterDAO;

    @Autowired
    private EmployeeCostCenterAssignmentFixtureDAO costCenterAssignmentDAO;

    @Autowired
    private QuotaRuleFixtureDAO quotaDAO;

    @Autowired
    private BudgetFixtureDAO budgetDAO;

    @Autowired
    private ExpenseEntryService entryService;

    @Autowired
    private InvoiceReceiptService receiptService;

    @Autowired
    private InvoiceDAO invoiceDAO;

    @Autowired
    private TaxVerifyFixtureDAO taxVerifyDAO;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webContext).build();
    }

    // 主流程：建草稿 → 整单保存（引用本人消费主张）→ 提交，申请与报销单同成败。
    @Test
    void filesDirectReimbursementThroughAgent() throws Exception {
        // 1. 准备：申请人、审批人与职责；一笔本人消费主张
        newEmployee("F1001", "张三", "claimant");
        newEmployee("F2001", "李四", "approver");
        dutyDAO.assign(DutyCode.financeApproval, "F2001");
        dutyDAO.assign(DutyCode.cashier, "F2001");
        seedCostCenters("F1001", "F2001");
        long invoiceId = receiveInvoice("F1001", "DEV-INV-8001", "800");
        String token = token("F1001");

        // 2. 建草稿 → 草稿状态，服务端给出保存 / 提交 / 作废
        String created = mockMvc.perform(post("/api/agent/filings")
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"客户拜访\",\"costCenter\":\"" + COST_CENTER + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.status").value("draft"))
                .andExpect(jsonPath("$.filing.actions.actions[0].action").value("selectFilingEvidence"))
                .andExpect(jsonPath("$.filing.actions.actions[4].action").value("saveFiling"))
                .andExpect(jsonPath("$.filing.actions.actions[5].action").value("submitFiling"))
                .andExpect(jsonPath("$.filing.actions.actions[5].requiresConfirmation").value(true))
                .andReturn().getResponse().getContentAsString();
        long filingId = idOf(created);

        // 3. 在本单内登记消费（REV-EXP-51：消费登记即归属该单）
        String entryBody = mockMvc.perform(post("/api/agent/entries")
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"filingId\":" + filingId
                                + ",\"occurredAt\":\"2026-11-20T10:00:00.000+00:00\",\"amount\":800,"
                                + "\"scene\":\"客户拜访\",\"expenseType\":\"招待费\","
                                + "\"paymentMethod\":\"personalCard\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filingId").value(filingId))
                .andExpect(jsonPath("$.amount").value("800"))
                .andExpect(jsonPath("$.used").value(false))
                .andReturn().getResponse().getContentAsString();
        long entryId = idOf(entryBody);

        // 3.1 显式选入本单并占用；此时尚未与消费配对
        mockMvc.perform(post("/api/agent/filings/" + filingId + "/evidences/" + invoiceId + "/select")
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.selectedInvoices[0].id").value(invoiceId))
                .andExpect(jsonPath("$.filing.unpairedInvoices[0].id").value(invoiceId));

        // 4. 单内消费可查回，且尚未成行
        mockMvc.perform(get("/api/agent/entries").header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(entryId))
                .andExpect(jsonPath("$.items[0].filingId").value(filingId))
                .andExpect(jsonPath("$.items[0].used").value(false));

        // 4. 整单保存：引用该消费主张，报销金额缺省沿用消费金额
        mockMvc.perform(put("/api/agent/filings/" + filingId)
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"客户拜访\",\"costCenter\":\"" + COST_CENTER
                                + "\",\"lines\":[{\"entryId\":" + entryId + ",\"pairedInvoiceIds\":[" + invoiceId + "]}]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.reimburseTotal").value("800"))
                .andExpect(jsonPath("$.filing.lineCount").value(1))
                .andExpect(jsonPath("$.filing.lines[0].entryId").value(entryId));

        // 5. 任务清单里出现这张填报的草稿任务；办理对象与可办动作在详情里
        String draftWork = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].taskType").value("filingDraft"))
                .andExpect(jsonPath("$.items[0].taskId").isNumber())
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get("/api/agent/work/" + AgentWriteApiTest.JsonPathValue.taskId(draftWork, "filingDraft"))
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("directFiling"))
                .andExpect(jsonPath("$.objectId").value(filingId));

        // 6. 提交 → 报销单进入待审批，申请同成败
        mockMvc.perform(post("/api/agent/filings/" + filingId + "/submit")
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.status").value("submitted"))
                .andExpect(jsonPath("$.filing.lineCount").value(1))
                .andExpect(jsonPath("$.filing.lines[0].invoices[0].id").value(invoiceId))
                .andExpect(jsonPath("$.filing.actions.actions").isEmpty());

        // 7. 提交后消费已在单内成行
        mockMvc.perform(get("/api/agent/entries").header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].used").value(true));
    }

    // 助手整单保存也不能借明细输入绕过“先选入本单”；拒绝后草稿材料不变。
    @Test
    void rejectsPairingInvoiceNotSelectedThroughAgent() throws Exception {
        newEmployee("F1010", "凭证用户", "claimant");
        seedCostCenters("F1010");
        long invoiceId = receiveInvoice("F1010", "DEV-INV-UNSELECTED", "100");
        String token = token("F1010");
        String created = mockMvc.perform(post("/api/agent/filings")
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"客户拜访\",\"costCenter\":\"" + COST_CENTER + "\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long filingId = idOf(created);
        String entryBody = mockMvc.perform(post("/api/agent/entries")
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"filingId\":" + filingId
                                + ",\"occurredAt\":\"2026-11-20T10:00:00.000+00:00\",\"amount\":100,"
                                + "\"scene\":\"客户拜访\",\"expenseType\":\"招待费\",\"paymentMethod\":\"personalCard\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long entryId = idOf(entryBody);

        mockMvc.perform(put("/api/agent/filings/" + filingId)
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"客户拜访\",\"costCenter\":\"" + COST_CENTER
                                + "\",\"lines\":[{\"entryId\":" + entryId
                                + ",\"pairedInvoiceIds\":[" + invoiceId + "]}]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVOICE_NOT_SELECTED"));
        mockMvc.perform(get("/api/agent/filings/" + filingId).header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.lineCount").value(0))
                .andExpect(jsonPath("$.filing.selectedInvoices").isEmpty());
    }

    // 报销审批（UC-02-03 步骤 6、UC-02-02 步骤 5–6、REV-EXP-47）：提交后审批人的待办里出现 reimbursementApproval，
    // 整单详情可读，批准即认账；销办后审批人待办清空、再办同一单按不存在处理。申请人无审批权限，看不到审批待办。
    @Test
    void approvesSubmittedFilingThroughAgentWork() throws Exception {
        // 1. 准备：申请人、审批人、出纳（职责分设，待办落到谁手上一目了然）与一笔已准入票据
        newEmployee("F3001", "赵六", "claimant");
        newEmployee("F3002", "钱七", "approver");
        newEmployee("F3003", "吴十", "claimant");
        dutyDAO.assign(DutyCode.financeApproval, "F3002");
        // 认账会形成补付安排，安排待办按「出纳」职责解析责任人，未指定则批准时整体失败
        dutyDAO.assign(DutyCode.cashier, "F3003");
        seedCostCenters("F3001", "F3002");
        seedBudget("F3001");
        long invoiceId = receiveInvoice("F3001", "DEV-INV-8301", "600");
        String claimant = token("F3001");
        String approver = token("F3002");

        // 2. 申请人建草稿 → 登记消费 → 选入票据 → 整单保存 → 提交
        long filingId = idOf(mockMvc.perform(post("/api/agent/filings")
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"报销审批旅程\",\"costCenter\":\"" + COST_CENTER + "\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        long entryId = idOf(mockMvc.perform(post("/api/agent/entries")
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"filingId\":" + filingId
                                + ",\"occurredAt\":\"2026-11-20T10:00:00.000+00:00\",\"amount\":600,"
                                + "\"scene\":\"报销审批旅程\",\"expenseType\":\"招待费\","
                                + "\"paymentMethod\":\"personalCard\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        mockMvc.perform(post("/api/agent/filings/" + filingId + "/evidences/" + invoiceId + "/select")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk());
        mockMvc.perform(put("/api/agent/filings/" + filingId)
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"报销审批旅程\",\"costCenter\":\"" + COST_CENTER
                                + "\",\"lines\":[{\"entryId\":" + entryId + ",\"pairedInvoiceIds\":[" + invoiceId + "]}]}"))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/agent/filings/" + filingId + "/submit")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.status").value("submitted"));

        // 3. 审批人的任务清单里出现这条报销审批；金额、事由与可办动作都在任务详情里。申请人清单里没有
        String approvalWork = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].taskType").value("reimbursementApproval"))
                .andExpect(jsonPath("$.items[0].taskId").isNumber())
                .andReturn().getResponse().getContentAsString();
        String approvalDetail = mockMvc.perform(
                        get("/api/agent/work/" + AgentWriteApiTest.JsonPathValue.taskId(approvalWork,
                                "reimbursementApproval"))
                        .header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("reimbursementApproval"))
                .andExpect(jsonPath("$.detail.purpose").value("报销审批旅程"))
                .andExpect(jsonPath("$.detail.amount").value("600"))
                .andExpect(jsonPath("$.detail.actions.actions[0].action").value("approveFiling"))
                .andExpect(jsonPath("$.detail.actions.actions[0].requiresConfirmation").value(true))
                .andExpect(jsonPath("$.detail.actions.actions[1].action").value("rejectFiling"))
                .andReturn().getResponse().getContentAsString();
        long approvalId = AgentWriteApiTest.JsonPathValue.objectId(approvalDetail);
        mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.taskType == 'reimbursementApproval')]").isEmpty());

        // 4. 审批人可读审批单（带 filingId）与其所审整单（含明细与票据）；申请人读审批单被权限拒绝
        mockMvc.perform(get("/api/agent/filing-approvals/" + approvalId).header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filingId").value(filingId))
                .andExpect(jsonPath("$.approval.outcome").value("PENDING"))
                .andExpect(jsonPath("$.approval.purpose").value("报销审批旅程"))
                .andExpect(jsonPath("$.approval.applicantId").value("F3001"));
        mockMvc.perform(get("/api/agent/filing-approvals/" + approvalId + "/filing")
                        .header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.id").value(filingId))
                .andExpect(jsonPath("$.filing.lineCount").value(1))
                .andExpect(jsonPath("$.filing.lines[0].invoices[0].id").value(invoiceId));
        mockMvc.perform(get("/api/agent/filing-approvals/" + approvalId).header(BEARER, "Bearer " + claimant))
                .andExpect(status().isForbidden());

        // 5. 不填意见 → 拒绝；填意见批准 → 认账，审批单销办
        mockMvc.perform(post("/api/agent/filing-approvals/" + approvalId + "/approve")
                        .header(BEARER, "Bearer " + approver)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"  \"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("COMMENT_REQUIRED"));
        mockMvc.perform(post("/api/agent/filing-approvals/" + approvalId + "/approve")
                        .header(BEARER, "Bearer " + approver)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"同意报销\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.approval.outcome").value("APPROVED"))
                .andExpect(jsonPath("$.approval.decisionComment").value("同意报销"))
                .andExpect(jsonPath("$.approval.decidedAt").isNotEmpty())
                .andExpect(jsonPath("$.approval.actions.actions").isEmpty());

        // 6. 销办后：审批人任务清单清空，再办同一单按不存在处理；申请人读回报销单已认账
        mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());
        mockMvc.perform(post("/api/agent/filing-approvals/" + approvalId + "/reject")
                        .header(BEARER, "Bearer " + approver)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"再驳一次\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("APPROVAL_NOT_FOUND"));
        mockMvc.perform(get("/api/agent/filings/" + filingId).header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.status").value("effective"))
                .andExpect(jsonPath("$.filing.actions.blockedReason").value("已认账，等待资金结算"));
    }

    // 驳回报销：报销单退回草稿并保留驳回结论，申请人待办里重新出现这张填报可修订重提（UC-02-02 V3）。
    @Test
    void rejectsSubmittedFilingThroughAgentWork() throws Exception {
        // 1. 准备并提交一张直报
        newEmployee("F4001", "孙八", "claimant");
        newEmployee("F4002", "周九", "approver");
        dutyDAO.assign(DutyCode.financeApproval, "F4002");
        seedCostCenters("F4001", "F4002");
        long invoiceId = receiveInvoice("F4001", "DEV-INV-8401", "300");
        String claimant = token("F4001");
        String approver = token("F4002");
        long filingId = idOf(mockMvc.perform(post("/api/agent/filings")
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"驳回旅程\",\"costCenter\":\"" + COST_CENTER + "\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        long entryId = idOf(mockMvc.perform(post("/api/agent/entries")
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"filingId\":" + filingId
                                + ",\"occurredAt\":\"2026-11-20T10:00:00.000+00:00\",\"amount\":300,"
                                + "\"scene\":\"驳回旅程\",\"expenseType\":\"招待费\","
                                + "\"paymentMethod\":\"personalCard\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        mockMvc.perform(post("/api/agent/filings/" + filingId + "/evidences/" + invoiceId + "/select")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk());
        mockMvc.perform(put("/api/agent/filings/" + filingId)
                        .header(BEARER, "Bearer " + claimant)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"驳回旅程\",\"costCenter\":\"" + COST_CENTER
                                + "\",\"lines\":[{\"entryId\":" + entryId + ",\"pairedInvoiceIds\":[" + invoiceId + "]}]}"))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/agent/filings/" + filingId + "/submit")
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk());

        // 2. 审批人从任务清单领出审批单并驳回
        String approvalWork = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].taskType").value("reimbursementApproval"))
                .andReturn().getResponse().getContentAsString();
        long approvalId = AgentWriteApiTest.JsonPathValue.objectId(mockMvc.perform(
                        get("/api/agent/work/" + AgentWriteApiTest.JsonPathValue.taskId(approvalWork,
                                "reimbursementApproval"))
                        .header(BEARER, "Bearer " + approver))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("reimbursementApproval"))
                .andReturn().getResponse().getContentAsString());
        mockMvc.perform(post("/api/agent/filing-approvals/" + approvalId + "/reject")
                        .header(BEARER, "Bearer " + approver)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"comment\":\"补充发票\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.approval.outcome").value("REJECTED"))
                .andExpect(jsonPath("$.approval.decisionComment").value("补充发票"));

        // 3. 报销单回到已驳回，申请人任务清单里重新出现这张填报的修订任务，可修订后重提
        mockMvc.perform(get("/api/agent/filings/" + filingId).header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.status").value("rejected"))
                .andExpect(jsonPath("$.filing.rejectReason").value("补充发票"))
                .andExpect(jsonPath("$.filing.actions.actions[5].action").value("submitFiling"));
        String revisionWork = mockMvc.perform(get("/api/agent/work").header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].taskType").value("filingRevision"))
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(get("/api/agent/work/" + AgentWriteApiTest.JsonPathValue.taskId(revisionWork,
                                "filingRevision"))
                        .header(BEARER, "Bearer " + claimant))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objectType").value("directFiling"))
                .andExpect(jsonPath("$.objectId").value(filingId));
    }

    // 负向：明细为空的草稿不能提交，拒绝后仍是草稿。
    @Test
    void rejectsSubmitWithoutLines() throws Exception {
        newEmployee("F1001", "张三", "claimant");
        newEmployee("F2001", "李四", "approver");
        dutyDAO.assign(DutyCode.financeApproval, "F2001");
        dutyDAO.assign(DutyCode.cashier, "F2001");
        seedCostCenters("F1001", "F2001");
        String token = token("F1001");

        String created = mockMvc.perform(post("/api/agent/filings")
                        .header(BEARER, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"客户拜访\",\"costCenter\":\"" + COST_CENTER + "\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long filingId = idOf(created);

        mockMvc.perform(post("/api/agent/filings/" + filingId + "/submit")
                        .header(BEARER, "Bearer " + token))
                .andExpect(status().isBadRequest());

        mockMvc.perform(get("/api/agent/filings/" + filingId).header(BEARER, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.status").value("draft"));
    }

    // 负向：作废后不能修改；他人填报按不存在处理。
    @Test
    void abandonsDraftAndHidesOthersFilings() throws Exception {
        newEmployee("F1001", "张三", "claimant");
        newEmployee("F1002", "王五", "claimant");
        seedCostCenters("F1001", "F1002");
        String owner = token("F1001");
        String other = token("F1002");

        String created = mockMvc.perform(post("/api/agent/filings")
                        .header(BEARER, "Bearer " + owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"purpose\":\"客户拜访\",\"costCenter\":\"" + COST_CENTER + "\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long filingId = idOf(created);

        mockMvc.perform(get("/api/agent/filings/" + filingId).header(BEARER, "Bearer " + other))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("FILING_NOT_FOUND"));

        mockMvc.perform(post("/api/agent/filings/" + filingId + "/abandon")
                        .header(BEARER, "Bearer " + owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"重复填报\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.filing.status").value("abandoned"))
                .andExpect(jsonPath("$.filing.actions.blockedReason").value("已作废，不可再操作"));
    }

    private long receiveInvoice(String employeeId, String invoiceNo, String amount) {
        Employee employee = employeeDAO.findByEmployeeId(employeeId);
        assertNotNull(employee);
        taxVerifyDAO.create(invoiceNo, true);
        Invoice invoice = receiptService.receiveAndCheck(employee, invoiceNo, "0443", new Date(),
                new BigDecimal(amount), "CNY", "示例公司", "91310000TEST", new Date());
        return invoice.getId();
    }

    private String token(String accountId) {
        return tokenService.issue(accountId, Set.of("read", "propose", "confirm"),
                "agent-sess-" + accountId, Duration.ofMinutes(15)).rawToken();
    }

    private void newEmployee(String employeeId, String name, String role) {
        employeeService.createEmployee(employeeId, name, "6222-" + employeeId, name);
        Account account = accountDAO.findByAccountId(employeeId);
        assertNotNull(account, "建档应同时开通同工号账号");
        account.resetToTemporaryPassword(TEMP_PASSWORD);
        account.changeOwnPassword(TEMP_PASSWORD, FINAL_PASSWORD);
        if ("approver".equals(role)) {
            catalogService.bootstrapExpenseApprover(employeeId);
        } else {
            catalogService.bootstrapExpenseClaimant(employeeId);
        }
    }

    private void seedCostCenters(String... employeeIds) {
        costCenterDAO.create(COST_CENTER, "测试中心");
        for (String employeeId : employeeIds) {
            costCenterAssignmentDAO.grant(employeeId, COST_CENTER);
        }
    }

    // 批准即认账：认账要消耗预算，审批 journey 还得有额度与预算事实
    private void seedBudget(String claimantId) {
        quotaDAO.create(claimantId, "CNY", money("10000"), 3, money("30000"));
        budgetDAO.create(COST_CENTER, "CNY", money("100000"));
    }

    private Money money(String amount) {
        Money money = new Money();
        money.setAmount(new BigDecimal(amount));
        money.setCurrency("CNY");
        return money;
    }

    private long idOf(String json) {
        int at = json.indexOf("\"id\":");
        int start = at + "\"id\":".length();
        int end = start;
        while (end < json.length() && Character.isDigit(json.charAt(end))) {
            end++;
        }
        return Long.parseLong(json.substring(start, end));
    }
}
