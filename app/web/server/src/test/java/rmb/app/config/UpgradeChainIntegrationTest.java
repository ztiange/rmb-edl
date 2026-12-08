package rmb.app.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.ImportResource;
import org.springframework.context.event.ContextRefreshedEvent;
import org.springframework.context.support.PropertySourcesPlaceholderConfigurer;
import org.springframework.core.env.MapPropertySource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.orm.jpa.SharedEntityManagerCreator;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import edu.fudan.langlab.domain.caseplan.CaseTaskExtension;
import edu.fudan.langlab.domain.caseplan.CaseTaskRuntime;
import edu.fudan.langlab.domain.updater.IUpgrader;
import edu.fudan.langlab.domain.updater.UpdateServie;
import edu.fudan.langlab.domain.updater.UpgradeApplicationListener;
import edu.fudan.langlab.domain.workflow.WorkflowParticipantRef;
import jakarta.persistence.EntityManagerFactory;
import rmb.app.auth.SessionSystemUserService;
import rmb.domain.Money;
import rmb.domain.accessctl.ActionDAO;
import rmb.domain.accessctl.RoleDAO;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.authorder.AdvanceApplicationDAO;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.fundexecution.FundDirection;
import rmb.domain.fundexecution.FundPurpose;
import rmb.domain.fundexecution.FundSourceRef;
import rmb.domain.fundexecution.integration.FundArrangementCase;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.organization.integration.ApplicantRefFromEmployee;

class UpgradeChainIntegrationTest {

    private static final List<String> UPGRADERS = List.of(
            "rmb.domain.accessctl.SeedAccessControl",
            "rmb.domain.accessctl.SeedOrganizationCatalog",
            "rmb.domain.accessctl.SeedAuthorderCatalog",
            "rmb.domain.accessctl.SeedAdvanceCatalog",
            "rmb.domain.accessctl.SeedFundImportCatalog",
            "rmb.domain.accessctl.SeedReimbursementCatalog",
            "rmb.domain.accessctl.SeedFundConfirmationCatalog",
            "rmb.domain.accessctl.SeedReimbursementApprovalCatalog",
            "rmb.domain.accessctl.SeedAdvanceSettlementCatalog",
            "rmb.domain.accessctl.SeedAdvanceFilingCatalog",
            "rmb.domain.fundexecution.MergeFundArrangementCases",
            "rmb.domain.fundexecution.MoveAdvanceRefundTasks",
            "rmb.domain.caseplan.MoveCaseTasksToIntegration");

    private static final String TARGET_VERSION = "V_0_13";
    private static final int TARGET_STEPS = 24;

    @Test
    void freshDatabaseReachesTargetAndRepeatedRefreshDoesNotReplay() {
        String url = databaseUrl();
        try (var context = openContext(url, true, false)) {
            JdbcTemplate jdbc = jdbc(url);
            assertCatalog(context);
            assertEquals(TARGET_VERSION, version(jdbc));
            assertEquals(TARGET_STEPS, historyIds(jdbc).size());
            assertEquals(1, context.getBeansOfType(UpgradeApplicationListener.class).size());
            List<String> history = historyIds(jdbc);

            context.publishEvent(new ContextRefreshedEvent(context));

            assertEquals(history, historyIds(jdbc));
            assertEquals(TARGET_VERSION, version(jdbc));
            assertCatalog(context);
        }
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9})
    void restartUpgradesOnlyMissingSuffix(int completed) {
        String url = databaseUrl();
        preparePrefix(url, completed);
        List<String> previousHistory = historyIds(jdbc(url));

        try (var context = openContext(url, false, false)) {
            assertEquals(TARGET_VERSION, version(jdbc(url)));
            assertEquals(TARGET_STEPS, historyIds(jdbc(url)).size());
            assertTrue(historyIds(jdbc(url)).containsAll(previousHistory));
            assertCatalog(context);
        }
    }

    @Test
    void movesExistingFundTasksToMergedCaseWithoutReissuingThem() {
        String url = databaseUrl();
        preparePrefix(url, 10);
        String hostType = FundArrangement.class.getName();
        String mergedCase = FundArrangementCase.class.getName();
        String pendingCase = "rmb.domain.fundexecution.FundPendingCase";
        String matchingCase = "rmb.domain.fundexecution.FundMatchingCase";
        String pendingTask = "ArrangementPendingTask";
        String matchingTask = "ArrangementMatchingTask";
        long paymentId = 101L;
        long refundId = 102L;
        var owner = WorkflowParticipantRef.of(1L, Employee.class.getName());
        List<Long> taskIds;
        try (var context = openContext(url, false, true)) {
            var runtime = context.getBean(CaseTaskRuntime.class);
            var transaction = new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
            taskIds = transaction.execute(status -> List.of(
                    runtime.ensureTask(pendingCase, hostType, paymentId, pendingTask,
                            "资金安排待办理", "出纳待办理", "", null, owner, false, pendingCase).getId(),
                    runtime.ensureTask(matchingCase, hostType, refundId, matchingTask,
                            "资金安排待匹配", "待匹配银行流水", "", null, owner, false, matchingCase).getId()));
        }

        try (var context = openContext(url, false, false)) {
            assertEquals(TARGET_VERSION, version(jdbc(url)));
            var runtime = context.getBean(CaseTaskRuntime.class);
            var transaction = new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
            transaction.executeWithoutResult(status -> {
                assertTrue(runtime.activeTasks(pendingCase, hostType, paymentId).isEmpty());
                assertTrue(runtime.activeTasks(matchingCase, hostType, refundId).isEmpty());
                assertEquals(taskIds.get(0), runtime.ensureTask(mergedCase, hostType, paymentId, pendingTask,
                        "资金安排待办理", "出纳待办理", "", null, owner, false, mergedCase).getId());
                var tasks = runtime.activeTasks(mergedCase, hostType, refundId);
                assertEquals(1, tasks.size());
                assertEquals(taskIds.get(1), tasks.getFirst().getId());
                var extension = (CaseTaskExtension) tasks.getFirst().getExtension();
                assertEquals(mergedCase, extension.getCaseName());
                assertEquals(mergedCase, extension.getHandlerType());
                assertEquals(mergedCase + "|" + hostType + "|" + refundId + "|" + matchingTask + "|1",
                        extension.getExecutionKey());
                runtime.closeTask(mergedCase, hostType, refundId, matchingTask);
                assertTrue(runtime.activeTasks(mergedCase, hostType, refundId).isEmpty());
            });
        }
    }

    @Test
    void movesInProgressRefundTaskFromApplicationToArrangement() {
        String url = databaseUrl();
        preparePrefix(url, 11);
        String oldCase = "rmb.domain.authorder.AdvanceApplicationCase";
        String newCase = FundArrangementCase.class.getName();
        String applicationType = AdvanceApplication.class.getName();
        String arrangementType = FundArrangement.class.getName();
        String declaration = "AdvanceRefundTask";
        record RefundFixture(Long applicationId, Long arrangementId, Long taskId, String slotKey) {}
        RefundFixture fixture;
        try (var context = openContext(url, false, true)) {
            var transaction = new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
            fixture = transaction.execute(status -> {
                var employee = context.getBean(EmployeeDAO.class).create("U-RF-01", "借款员工");
                var application = context.getBean(AdvanceApplicationDAO.class)
                        .create(ApplicantRefFromEmployee.toRef(employee));
                Money balance = new Money();
                balance.setAmount(new BigDecimal("350"));
                balance.setCurrency("CNY");
                var arrangement = context.getBean(FundArrangementDAO.class).create(
                        FundSourceRef.of(application.getId(), applicationType), FundDirection.refund,
                        "6222-U-RF-01", balance, new Date(), FundPurpose.refund);
                var task = context.getBean(CaseTaskRuntime.class)
                        .activeTasks(newCase, arrangementType, arrangement.getId()).getFirst();
                var extension = (CaseTaskExtension) task.getExtension();
                return new RefundFixture(application.getId(), arrangement.getId(), task.getId(), extension.getSlotKey());
            });
            // 模拟 V_0_11 的任务记录，资金安排仍引用原申请。
            var entityManager = SharedEntityManagerCreator.createSharedEntityManager(
                    context.getBean(EntityManagerFactory.class));
            String oldKey = oldCase + "|" + applicationType + "|" + fixture.applicationId() + "|" + declaration;
            transaction.executeWithoutResult(status -> {
                assertEquals(1, entityManager.createQuery("""
                        update CaseTaskSlot set caseName = :route, hostType = :host, hostId = :id, slotKey = :key
                         where slotKey = :currentKey
                        """).setParameter("route", oldCase).setParameter("host", applicationType)
                        .setParameter("id", fixture.applicationId()).setParameter("key", oldKey)
                        .setParameter("currentKey", fixture.slotKey()).executeUpdate());
                assertEquals(1, entityManager.createQuery("""
                        update CaseTaskExtension set caseName = :route, hostType = :host, hostId = :id,
                               slotKey = :key, targetType = :host, targetId = :id, handlerType = :route,
                               executionKey = :executionKey where slotKey = :currentKey
                        """).setParameter("route", oldCase).setParameter("host", applicationType)
                        .setParameter("id", fixture.applicationId()).setParameter("key", oldKey)
                        .setParameter("executionKey", oldKey + "|1")
                        .setParameter("currentKey", fixture.slotKey()).executeUpdate());
            });
        }

        try (var context = openContext(url, false, false)) {
            var transaction = new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
            var runtime = context.getBean(CaseTaskRuntime.class);
            transaction.executeWithoutResult(status -> {
                assertTrue(runtime.activeTasks(oldCase, applicationType, fixture.applicationId()).stream()
                        .noneMatch(task -> declaration.equals(task.getTaskType())));
                var tasks = runtime.activeTasks(newCase, arrangementType, fixture.arrangementId());
                assertEquals(1, tasks.size());
                assertEquals(fixture.taskId(), tasks.getFirst().getId());
                var extension = (CaseTaskExtension) tasks.getFirst().getExtension();
                assertEquals(fixture.arrangementId(), extension.getTargetId());
                assertEquals(arrangementType, extension.getTargetType());
                assertEquals(fixture.slotKey() + "|1", extension.getExecutionKey());
            });
        }
    }

    @Test
    void disabledProfileHasNoUpgradeEntryAndDoesNotInitializeState() {
        String url = databaseUrl();
        try (var context = openContext(url, true, true)) {
            assertTrue(context.getBeansOfType(UpgradeApplicationListener.class).isEmpty());
            assertEquals(0, jdbc(url).queryForObject("select count(*) from upsystemupdatestatus", Integer.class));
            assertTrue(historyIds(jdbc(url)).isEmpty());
            assertNull(context.getBean(ActionDAO.class).findAction("accessctl", "configure"));
            assertNull(context.getBean(ActionDAO.class).findAction("duty", "configureDuty"));
        }
    }

    @Test
    void failureRollsBackEntireAttemptAndRestartCanRecover() {
        String url = databaseUrl();
        preparePrefix(url, 3);
        List<String> previousHistory = historyIds(jdbc(url));
        try (var context = configuredContext(url, false, false, UPGRADERS.get(3),
                upgrader -> new Delegating(upgrader) {
                    @Override
                    public void doUpgrade() {
                        super.doUpgrade();
                        throw new IllegalStateException("injected upgrade failure");
                    }
                })) {
            RuntimeException failure = assertThrows(RuntimeException.class, context::refresh);
            assertTrue(hasMessage(failure, "injected upgrade failure"));
        }

        assertEquals("V_0_3", version(jdbc(url)));
        assertEquals(previousHistory, historyIds(jdbc(url)));
        try (var inspection = openContext(url, false, true)) {
            ActionDAO rbac = inspection.getBean(ActionDAO.class);
            assertNotNull(rbac.findAction("authorder", "registerDirect"));
            assertNull(rbac.findAction("authorder", "applyAdvance"));
            assertNull(rbac.findAction("authorder", "settleAdvance"));
            assertNull(rbac.findAction("duty", "configureDuty"));
        }
        try (var restarted = openContext(url, false, false)) {
            assertEquals(TARGET_VERSION, version(jdbc(url)));
            assertEquals(TARGET_STEPS, historyIds(jdbc(url)).size());
            assertTrue(historyIds(jdbc(url)).containsAll(previousHistory));
            assertCatalog(restarted);
        }
    }

    @Test
    void unknownVersionRefusesStartupWithoutRunningUpgrades() {
        String url = databaseUrl();
        preparePrefix(url, 3);
        jdbc(url).update("update upsystemupdatestatus set curVersion = ?", "V_0_14");
        List<String> previousHistory = historyIds(jdbc(url));

        try (var context = configuredContext(url, false, false)) {
            RuntimeException failure = assertThrows(RuntimeException.class, context::refresh);
            assertTrue(hasMessage(failure, "Unsupported database upgrade version V_0_14"));
        }

        assertEquals("V_0_14", version(jdbc(url)));
        assertEquals(previousHistory, historyIds(jdbc(url)));
        try (var inspection = openContext(url, false, true)) {
            assertNull(inspection.getBean(ActionDAO.class).findAction("duty", "configureDuty"));
        }
    }

    @Test
    void duplicatedChainRefusesStartupBeforeRunningUpgrades() {
        String url = databaseUrl();
        preparePrefix(url, 0);

        try (var context = configuredContext(url, false, false, UPGRADERS.get(3),
                upgrader -> new OverriddenFrom(upgrader, "V_0_2"))) {
            RuntimeException failure = assertThrows(RuntimeException.class, context::refresh);
            assertTrue(hasMessage(failure, "Duplicate upgrade from V_0_2"));
        }

        assertEquals("V_0_0", version(jdbc(url)));
        assertTrue(historyIds(jdbc(url)).isEmpty());
    }

    private void preparePrefix(String url, int completed) {
        try (var context = openContext(url, true, true)) {
            var transaction = new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
            transaction.executeWithoutResult(status -> {
                context.getBean(UpdateServie.class).getSystemUpdateStatus();
                for (int i = 0; i < completed; i++) {
                    context.getBean(UPGRADERS.get(i), IUpgrader.class).doUpgrade();
                }
            });
        }
        assertEquals("V_0_" + completed, version(jdbc(url)));
    }

    private void assertCatalog(AnnotationConfigApplicationContext context) {
        ActionDAO actionDAO = context.getBean(ActionDAO.class);
        RoleDAO roleDAO = context.getBean(RoleDAO.class);
        assertNotNull(actionDAO.findAction("accessctl", "configure"));
        assertNotNull(actionDAO.findAction("accessctl", "manageAccount"));
        assertNotNull(actionDAO.findAction("accessctl", "bindIdentity"));
        assertNotNull(actionDAO.findAction("organization", "manageEmployee"));
        assertNotNull(actionDAO.findAction("authorder", "registerDirect"));
        assertNotNull(actionDAO.findAction("authorder", "applyAdvance"));
        assertNotNull(actionDAO.findAction("authorder", "approveAdvance"));
        assertNotNull(actionDAO.findAction("authorder", "settleAdvance"));
        assertNotNull(actionDAO.findAction("authorder", "settleAdvanceAny"));
        assertNotNull(actionDAO.findAction("fundexecution", "handleArrangement"));
        assertNotNull(actionDAO.findAction("fundexecution", "importStatements"));
        assertNotNull(actionDAO.findAction("duty", "configureDuty"));
        assertNotNull(actionDAO.findAction("reimbursement", "fileDirect"));
        assertNotNull(actionDAO.findAction("reimbursement", "fileAdvance"));
        assertNotNull(actionDAO.findAction("reimbursement", "approveFiling"));
        assertNotNull(actionDAO.findAction("fundexecution", "releaseMatch"));
        assertNotNull(roleDAO.findByCode("permission-admin"));
        assertNotNull(roleDAO.findByCode("organization-admin"));
        assertNotNull(roleDAO.findByCode("expense-claimant"));
        assertNotNull(roleDAO.findByCode("expense-approver"));
        assertNotNull(roleDAO.findByCode("cashier"));
        assertNotNull(roleDAO.findByCode("duty-admin"));
    }

    private AnnotationConfigApplicationContext openContext(String url, boolean create, boolean disabled) {
        AnnotationConfigApplicationContext context = configuredContext(url, create, disabled);
        try {
            context.refresh();
            return context;
        } catch (RuntimeException | Error failure) {
            context.close();
            throw failure;
        }
    }

    private AnnotationConfigApplicationContext configuredContext(String url, boolean create, boolean disabled) {
        return configuredContext(url, create, disabled, null, null);
    }

    private AnnotationConfigApplicationContext configuredContext(String url, boolean create, boolean disabled,
            String beanName, Function<IUpgrader, IUpgrader> replacement) {
        var context = new AnnotationConfigApplicationContext();
        if (disabled) {
            context.getEnvironment().setActiveProfiles("nodbupdate");
        }
        context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("test-database", Map.of(
                "db.driver", "org.hsqldb.jdbcDriver", "db.url", url, "db.user", "sa", "db.password", "",
                "db.ddl", create ? "create" : "validate")));
        context.register(TestContext.class);
        if (beanName != null) {
            context.getBeanFactory().addBeanPostProcessor(new BeanPostProcessor() {
                @Override
                public Object postProcessAfterInitialization(Object bean, String name) {
                    if (beanName.equals(name) && bean instanceof IUpgrader upgrader) {
                        return replacement.apply(upgrader);
                    }
                    return bean;
                }
            });
        }
        return context;
    }

    private String databaseUrl() {
        return "jdbc:hsqldb:mem:upgrade-" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1";
    }

    private JdbcTemplate jdbc(String url) {
        return new JdbcTemplate(new DriverManagerDataSource(url, "sa", ""));
    }

    private String version(JdbcTemplate jdbc) {
        return jdbc.queryForObject("select curVersion from upsystemupdatestatus", String.class);
    }

    private List<String> historyIds(JdbcTemplate jdbc) {
        return jdbc.queryForList("select id from upupdatestaterecord order by id", String.class);
    }

    private boolean hasMessage(Throwable failure, String message) {
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            if (cause.getMessage() != null && cause.getMessage().contains(message)) {
                return true;
            }
        }
        return false;
    }

    private static class Delegating implements IUpgrader {

        private final IUpgrader delegate;

        Delegating(IUpgrader delegate) {
            this.delegate = delegate;
        }

        @Override
        public void doUpgrade() {
            delegate.doUpgrade();
        }

        @Override
        public String getFromVersion() {
            return delegate.getFromVersion();
        }

        @Override
        public String getToVersion() {
            return delegate.getToVersion();
        }

        @Override
        public List<String> getSteps() {
            return delegate.getSteps();
        }
    }

    private static final class OverriddenFrom extends Delegating {

        private final String from;

        OverriddenFrom(IUpgrader delegate, String from) {
            super(delegate);
            this.from = from;
        }

        @Override
        public String getFromVersion() {
            return from;
        }
    }

    @TestConfiguration(proxyBeanMethods = false)
    @ImportResource("classpath:app-context.xml")
    @Import(SessionSystemUserService.class)
    static class TestContext {
        @Bean
        static PropertySourcesPlaceholderConfigurer placeholders() {
            return new PropertySourcesPlaceholderConfigurer();
        }
    }
}
