package rmb.app.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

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

import edu.fudan.langlab.domain.updater.IUpgrader;
import edu.fudan.langlab.domain.updater.UpdateServie;
import edu.fudan.langlab.domain.updater.UpgradeApplicationListener;
import rmb.app.auth.SessionSystemUserService;
import rmb.domain.accessctl.ActionDAO;
import rmb.domain.accessctl.RoleDAO;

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
            "rmb.domain.accessctl.SeedAdvanceFilingCatalog");

    private static final String TARGET_VERSION = "V_0_10";
    private static final int TARGET_STEPS = 21;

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
        jdbc(url).update("update upsystemupdatestatus set curVersion = ?", "V_0_11");
        List<String> previousHistory = historyIds(jdbc(url));

        try (var context = configuredContext(url, false, false)) {
            RuntimeException failure = assertThrows(RuntimeException.class, context::refresh);
            assertTrue(hasMessage(failure, "Unsupported database upgrade version V_0_11"));
        }

        assertEquals("V_0_11", version(jdbc(url)));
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
            context.getBean(UpdateServie.class).getSystemUpdateStatus();
            for (int i = 0; i < completed; i++) {
                context.getBean(UPGRADERS.get(i), IUpgrader.class).doUpgrade();
            }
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
