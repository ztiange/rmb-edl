package rmb.agent.fundexecution;

import java.util.ArrayList;
import java.util.Date;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import edu.fudan.mylang.pf.IObjectFactory;
import jakarta.servlet.http.HttpServletRequest;
import rmb.app.auth.Permissions;
import rmb.app.auth.RequiresPermission;
import rmb.app.common.ApiRejection;
import rmb.app.core.fund.FundMatchOrchestrator;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.RequiresAgentScope;
import rmb.domain.fundexecution.BankStatement;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.fundexecution.FundSourceRef;
import rmb.domain.fundexecution.MatchGroup;
import rmb.domain.fundexecution.MatchGroupDAO;
import rmb.domain.organization.Employee;
import rmb.agent.channel.ConfirmInChat;
import rmb.agent.channel.Facts;
import rmb.agent.channel.Subjects;
import rmb.agent.channel.WriteGuard;

/**
 * 出纳与资金执行侧接口（UC-01-01 步骤 7–8、UC-13-02）。
 *
 * 执行确认登记「已办理」，流水核对登记「已匹配」；两者都不判定银行到账——
 * 到账是银行的事实。付款在登记「已办理」后即成立放款/补付，退款等到账匹配后登记；
 * 这两段登记归 FundMatchOrchestrator，与页面通道同一份编排。
 */
@RestController
@RequestMapping("/api/agent")
public class FundController {

    public record AutoMatchRequest(Long arrangementId) {
    }

    public record ManualMatchRequest(Long arrangementId, List<Long> statementIds) {
    }

    @Autowired
    private FundArrangementDAO arrangementDAO;

    @Autowired
    private MatchGroupDAO matchGroupDAO;

    @Autowired
    private FundMatchOrchestrator orchestrator;

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private FundFacts facts;

    @Autowired
    private rmb.app.core.workflow.TaskCenter taskCenter;

    @Autowired
    private WriteGuard guard;

    @Autowired
    private Subjects subjects;

    // 出纳待办理（付款方向）与待匹配（已声明）一起给出：助手据此决定先办哪件事
    @GetMapping("/arrangements")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional(readOnly = true)
    public Facts.ArrangementList arrangements() {
        List<Facts.Arrangement> items = new ArrayList<>();
        for (rmb.app.core.workflow.TaskCenter.EntityTask<FundArrangement> task : taskCenter.myPendingArrangements()) {
            FundArrangement arrangement = task.target();
            if (arrangement.getFundDirection() != FundDirection.payment) {
                continue;
            }
            items.add(facts.of(arrangement));
        }
        for (rmb.app.core.workflow.TaskCenter.EntityTask<FundArrangement> task : taskCenter.myMatchingArrangements()) {
            items.add(facts.of(task.target()));
        }
        return new Facts.ArrangementList(java.time.Instant.now().toString(), items);
    }

    @GetMapping("/arrangements/{id}")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional(readOnly = true)
    public Facts.ArrangementDetail arrangement(@PathVariable long id) {
        return new Facts.ArrangementDetail(java.time.Instant.now().toString(), facts.of(requireArrangement(id)));
    }

    // 候选流水：同一对方账号、同一基准日期且未被有效匹配占用
    @GetMapping("/arrangements/{id}/candidates")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional(readOnly = true)
    public Facts.StatementList candidates(@PathVariable long id) {
        FundArrangement arrangement = requireArrangement(id);
        if (!Boolean.TRUE.equals(arrangement.isDeclared())) {
            throw ApiRejection.badRequest("ARRANGEMENT_NOT_DECLARED", "安排尚未声明已办理，不能发起匹配");
        }
        List<Facts.Statement> items = new ArrayList<>();
        for (BankStatement statement : orchestrator.candidatesOf(arrangement)) {
            items.add(facts.of(statement));
        }
        return new Facts.StatementList(java.time.Instant.now().toString(), items);
    }

    // 步骤 8：网银办理后声明「已办理」，只登记声明人与时间；退款安排由借款员工本人声明
    @PostMapping("/arrangements/{id}/declare")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional
    public Facts.ArrangementDetail declare(@PathVariable long id, HttpServletRequest request) {
        Employee employee = subjects.requireEmployee();
        FundArrangement arrangement = requireArrangement(id);
        if (arrangement.getFundDirection() == FundDirection.refund) {
            throw ApiRejection.forbidden("REFUND_DECLARATION_BY_OWNER_ONLY",
                    "退款办理声明须由借款员工本人在结清页办理，出纳不代声明");
        }
        Facts.Arrangement snapshot = facts.of(arrangement);
        guard.requireConfirmation(request, "declare", "arrangement", id, "声明资金安排已办理", List.of(
                new ConfirmInChat.Item("资金安排", "#" + id),
                new ConfirmInChat.Item("方向", textOf(snapshot.fundDirection())),
                new ConfirmInChat.Item("金额", snapshot.amount() + " " + snapshot.currency()),
                new ConfirmInChat.Item("收款账号", textOf(snapshot.counterpartyAccount())),
                new ConfirmInChat.Item("声明后", "登记声明人与时间；付款安排同时登记放款/补付，流水随后核对")));
        orchestrator.declare(arrangement, employee.getName());
        return new Facts.ArrangementDetail(java.time.Instant.now().toString(), facts.of(arrangement));
    }

    // 有效匹配组（解除入口）
    @GetMapping("/matches/active")
    @RequiresAgentScope(AgentScopes.READ)
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional(readOnly = true)
    public Facts.MatchList activeMatches() {
        List<Facts.Match> items = new ArrayList<>();
        for (MatchGroup matchedGroup : matchGroupDAO.activeMatches()) {
            items.add(facts.of(matchedGroup));
        }
        return new Facts.MatchList(java.time.Instant.now().toString(), items);
    }

    // 自动匹配：候选内无满足净额条件的组合时拒绝，不产生部分匹配
    @PostMapping("/matches/auto")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional
    public Facts.Match auto(@RequestBody(required = false) AutoMatchRequest req, HttpServletRequest request) {
        Employee employee = subjects.requireEmployee();
        FundArrangement arrangement = requireDeclared(req == null ? null : req.arrangementId());
        Facts.Arrangement snapshot = facts.of(arrangement);
        guard.requireConfirmation(request, "matchAuto", "arrangement", arrangement.getId(), "自动匹配银行流水",
                List.of(
                        new ConfirmInChat.Item("资金安排", "#" + arrangement.getId()),
                        new ConfirmInChat.Item("金额", snapshot.amount() + " " + snapshot.currency()),
                        new ConfirmInChat.Item("匹配规则", "候选内按净额自动选取，不产生部分匹配"),
                        new ConfirmInChat.Item("匹配后", "安排转为已匹配，占用所选流水")));
        MatchGroup matchedGroup = orchestrator.autoMatch(arrangement, employee.getName());
        return facts.of(matchedGroup);
    }

    // 人工匹配（V1）：出纳选定流水，规则校验与自动匹配合一
    @PostMapping("/matches/manual")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.HANDLE_ARRANGEMENT)
    @Transactional
    public Facts.Match manual(@RequestBody(required = false) ManualMatchRequest req, HttpServletRequest request) {
        Employee employee = subjects.requireEmployee();
        FundArrangement arrangement = requireDeclared(req == null ? null : req.arrangementId());
        if (req.statementIds() == null || req.statementIds().isEmpty()) {
            throw ApiRejection.badRequest("STATEMENTS_REQUIRED", "请选择至少一笔流水");
        }
        List<BankStatement> statements = new ArrayList<>();
        for (Long statementId : req.statementIds()) {
            BankStatement statement = statementId == null ? null
                    : objectFactory.get(BankStatement.class, statementId);
            if (statement == null) {
                throw ApiRejection.badRequest("STATEMENT_NOT_FOUND", "所选流水不存在，请刷新后重试");
            }
            statements.add(statement);
        }
        Facts.Arrangement snapshot = facts.of(arrangement);
        guard.requireConfirmation(request, "matchManual", "arrangement", arrangement.getId(), "人工匹配银行流水",
                List.of(
                        new ConfirmInChat.Item("资金安排", "#" + arrangement.getId()),
                        new ConfirmInChat.Item("金额", snapshot.amount() + " " + snapshot.currency()),
                        new ConfirmInChat.Item("选中流水", statements.size() + " 笔"),
                        new ConfirmInChat.Item("匹配后", "安排转为已匹配，占用所选流水")));
        return facts.of(orchestrator.confirm(arrangement, statements, employee.getName()));
    }

    // 解除匹配（V7）：整组解除并恢复安排待匹配
    @PostMapping("/matches/{id}/release")
    @RequiresAgentScope(AgentScopes.PROPOSE)
    @RequiresPermission(resource = Permissions.FUNDEXECUTION, action = Permissions.RELEASE_MATCH)
    @Transactional
    public Facts.Match release(@PathVariable long id, HttpServletRequest request) {
        MatchGroup matchedGroup = objectFactory.get(MatchGroup.class, id);
        if (matchedGroup == null || !Boolean.TRUE.equals(matchedGroup.isActive())) {
            throw ApiRejection.notFound("MATCH_NOT_FOUND", "匹配组不存在或已解除");
        }
        Facts.Match snapshot = facts.of(matchedGroup);
        guard.requireConfirmation(request, "releaseMatch", "match", id, "解除资金匹配", List.of(
                new ConfirmInChat.Item("匹配组", "#" + id),
                new ConfirmInChat.Item("净额", snapshot.netAmount() + " " + snapshot.currency()),
                new ConfirmInChat.Item("流水", snapshot.statements().size() + " 笔"),
                new ConfirmInChat.Item("解除后", "整组解除，安排恢复待匹配，流水重新可用")));
        return facts.of(orchestrator.release(matchedGroup, subjects.accountId()));
    }

    private String textOf(String value) {
        return value == null || value.isBlank() ? "（未填）" : value;
    }

    private FundArrangement requireArrangement(long id) {
        FundArrangement arrangement = objectFactory.get(FundArrangement.class, id);
        if (arrangement == null) {
            throw ApiRejection.notFound("ARRANGEMENT_NOT_FOUND", "资金安排不存在");
        }
        return arrangement;
    }

    private FundArrangement requireDeclared(Long arrangementId) {
        if (arrangementId == null) {
            throw ApiRejection.badRequest("ARRANGEMENT_REQUIRED", "请选择要匹配的资金安排");
        }
        FundArrangement arrangement = requireArrangement(arrangementId);
        if (!Boolean.TRUE.equals(arrangement.isDeclared())) {
            throw ApiRejection.badRequest("ARRANGEMENT_NOT_DECLARED", "安排尚未声明已办理，不能发起匹配");
        }
        return arrangement;
    }
}
