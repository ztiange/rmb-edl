package rmb.app.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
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
import rmb.app.web.auth.AuthInterceptor;
import rmb.domain.accessctl.Account;
import rmb.domain.accessctl.AccountDAO;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.organization.EmployeeUser;
import rmb.domain.organization.ProcessActor;
import rmb.domain.organization.ProcessActorDAO;

// 会话身份桥（REV-AC-07，UC-12-03 §7 投影）：会话 accountId → Account.user → EmployeeUser；
// 流程参与者经 user.employee → ProcessActor（REV-ORG-08：参与者适配归属组织模块）。未绑定 / 无会话 → 身份为空。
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
    private ProcessActorDAO processActorDAO;
    @Autowired
    private PlatformTransactionManager transactionManager;

    @AfterEach
    void clearRequestContext() {
        RequestContextHolder.resetRequestAttributes();
    }

    // 绑定账号的会话 → 平台 User 为员工的 EmployeeUser；参与者建立前 Party 为空，建立后取得 ProcessActor。
    @Test
    void bridgesSessionAccountToEmployeeUserAndProcessActor() {
        // 1. 准备：建档即自动开通同工号账号并绑定流程身份（UC-12-02 流程 G、REV-ORG-07）；同一事务内完成，与控制器事务边界一致
        TransactionTemplate tx = new TransactionTemplate(transactionManager);
        Employee employee = tx.execute(s -> employeeDAO.create("E-BRIDGE-1", "桥接员工"));
        Account account = tx.execute(s -> accountDAO.findByAccountId("E-BRIDGE-1"));
        loginAs(account.getAccountId());

        // 2. 检查平台身份：userid 取工号，回指员工
        User user = systemUserService.getCurrentUser();
        assertInstanceOf(EmployeeUser.class, user);
        EmployeeUser employeeUser = (EmployeeUser) user;
        assertEquals("E-BRIDGE-1", employeeUser.getUserid());
        assertEquals(employee.getId(), employeeUser.getEmployee().getId());

        // 3. 尚未成为流程参与者 → Party 为空
        assertNull(systemUserService.getCurrentUserAsParty());

        // 4. 首次流程参与建立 ProcessActor → Party 可取得，且与员工对应
        ProcessActor actor = tx.execute(s -> processActorDAO.create(employeeDAO.findByEmployeeId("E-BRIDGE-1")));
        assertEquals(actor.getId(), ((ProcessActor) systemUserService.getCurrentUserAsParty()).getId());
    }

    // 未绑定账号可登录但流程身份为空（REV-AC-07：纯管理账号不能成为流程参与者）。
    @Test
    void unboundAccountHasNoProcessIdentity() {
        // 1. 准备：仅开通账号，不绑定
        TransactionTemplate tx = new TransactionTemplate(transactionManager);
        Account account = tx.execute(s -> accountDAO.create("bridge-acct-2"));
        loginAs(account.getAccountId());

        // 2. 检查：User 与 Party 均为空
        assertNull(systemUserService.getCurrentUser());
        assertNull(systemUserService.getCurrentUserAsParty());
    }

    // 无会话 / 非请求线程 → 身份为空，不抛异常。
    @Test
    void noSessionMeansNoIdentity() {
        // 1. 无请求上下文
        assertNull(systemUserService.getCurrentUser());

        // 2. 有请求但无会话
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));
        assertNull(systemUserService.getCurrentUser());
        assertNull(systemUserService.getCurrentUserAsParty());
    }

    private void loginAs(String accountId) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.getSession().setAttribute(AuthInterceptor.SESSION_ACCOUNT_ID, accountId);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
    }
}
