package rmb.agent.channel;

import java.time.Instant;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpServletRequest;
import rmb.app.auth.SessionSystemUserService;
import rmb.app.core.token.AgentScopes;
import rmb.app.core.token.AgentTokenService;
import rmb.app.core.token.RequiresAgentScope;
import rmb.domain.organization.Employee;

/**
 * 令牌自述：助手先确认「我现在代表谁、能用到什么时候」，再决定要不要读业务事实。
 *
 * 它不属于任何一个领域模块——回答的是通道自己的身份问题，所以留在 channel 包里。
 */
@RestController
@RequestMapping("/api/agent")
public class MeController {

    @Autowired
    private SessionSystemUserService systemUserService;

    @Autowired
    private WriteGuard guard;

    @GetMapping("/me")
    @RequiresAgentScope(AgentScopes.READ)
    @Transactional(readOnly = true)
    public Facts.Me me(HttpServletRequest request) {
        AgentTokenService.AgentToken token = (AgentTokenService.AgentToken) request
                .getAttribute(AuthInterceptor.REQUEST_AGENT_TOKEN);
        Employee employee = systemUserService.currentEmployee();
        String employeeId = employee == null ? null : employee.getEmployeeId();
        String employeeName = employee == null ? null : employee.getName();
        return new Facts.Me(token.accountId(), employeeId, employeeName,
                List.copyOf(token.scopes()), token.agentSessionId(),
                token.expiresAt().toString(), guard.confirmationMode(), Instant.now().toString());
    }
}
