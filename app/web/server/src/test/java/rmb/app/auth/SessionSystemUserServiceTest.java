package rmb.app.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import edu.fudan.langlab.domain.security.User;
import edu.fudan.langlab.domain.workflow.WorkflowParticipantRef;
import rmb.app.web.auth.AuthInterceptor;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.accessctl.integration.AccountabilityFromEmployee;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.organization.integration.WorkflowParticipantFromEmployee;

// 会话身份桥（REV-AC-11，UC-12-03 §7 投影）：会话 accountId → Account.accountability → Employee；
// 流程参与者经组织模块 ref-binding 投影（REV-ORG-08）。未绑定 / 无会话 → 员工与参与者身份为空。
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem:bridge-test",
        "db.ddl=create-drop"
})
class SessionSystemUserServiceTest {

    @Autowired
    private SessionSystemUserService systemUserService;
    @Autowired
    private AccountDAO accountDAO;
    @Autowired
    private EmployeeDAO employeeDAO;
    @Autowired
    private PlatformTransactionManager transactionManager;

    @AfterEach
    void clearRequestContext() {
        RequestContextHolder.resetRequestAttributes();
    }

    // 绑定账号的会话 → 当前员工为绑定员工；流程参与者由员工引用统一投影。
    @Test
    void bridgesSessionAccountToEmployeeAndWorkflowParticipant() {
        // 1. 准备：建档即自动开通同工号账号并绑定流程身份（UC-12-02 流程 G、REV-ORG-07）；同一事务内完成，与控制器事务边界一致
        TransactionTemplate tx = new TransactionTemplate(transactionManager);
        Employee employee = tx.execute(s -> employeeDAO.create("E-BRIDGE-1", "桥接员工"));
        Account account = tx.execute(s -> accountDAO.findByAccountId("E-BRIDGE-1"));
        assertEquals(AccountabilityFromEmployee.toRef(employee), account.getAccountability());
        loginAs(account.getAccountId());

        // 2. 检查当前员工：账号绑定员工，员工即工号对应档案
        assertEquals(employee.getId(), systemUserService.currentEmployee().getId());

        // 3. 检查流程参与者：由员工引用投影，标识与展示名一致
        WorkflowParticipantRef participant = systemUserService.getCurrentParticipant();
        assertEquals(WorkflowParticipantFromEmployee.toRef(employee), participant);
        assertEquals("桥接员工", participant.getDisplayName());

        // 4. 员工改名后，参与者取执行时的姓名，账号保留绑定时的快照。
        tx.executeWithoutResult(s -> employeeDAO.findByEmployeeId("E-BRIDGE-1")
                .changeProfile("桥接员工新名", null, null));
        assertEquals("桥接员工新名", systemUserService.getCurrentParticipant().getDisplayName());
        assertEquals("桥接员工", accountDAO.findByAccountId("E-BRIDGE-1")
                .getAccountability().getDisplayName());

        // 5. 检查平台操作日志所用的账号标识
        User user = systemUserService.getCurrentUser();
        assertEquals("E-BRIDGE-1", user.getUserid());
    }

    // 未绑定账号可登录，但员工与流程参与者身份为空（REV-AC-11：纯管理账号不能成为流程参与者）。
    @Test
    void unboundAccountHasNoProcessIdentity() {
        // 1. 准备：仅开通账号，不绑定
        TransactionTemplate tx = new TransactionTemplate(transactionManager);
        Account account = tx.execute(s -> accountDAO.create("bridge-acct-2"));
        loginAs(account.getAccountId());

        // 2. 检查：员工与流程参与者均为空，登录标识仍为账号
        assertNull(systemUserService.currentEmployee());
        assertNull(systemUserService.getCurrentParticipant());
        assertEquals("bridge-acct-2", systemUserService.getCurrentUser().getUserid());
    }

    // 无会话 / 非请求线程 → 身份为空，不抛异常。
    @Test
    void noSessionMeansNoIdentity() {
        // 1. 无请求上下文
        assertNull(systemUserService.getCurrentUser());
        assertNull(systemUserService.currentEmployee());
        assertNull(systemUserService.getCurrentParticipant());

        // 2. 有请求但无会话
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));
        assertNull(systemUserService.getCurrentUser());
        assertNull(systemUserService.currentEmployee());
        assertNull(systemUserService.getCurrentParticipant());
    }

    private void loginAs(String accountId) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.getSession().setAttribute(AuthInterceptor.SESSION_ACCOUNT_ID, accountId);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
    }
}
