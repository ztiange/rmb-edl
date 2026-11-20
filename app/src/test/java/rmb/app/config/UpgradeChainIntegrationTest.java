package rmb.app.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Map;
import java.util.UUID;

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
import rmb.domain.accessctl.RbacService;

class UpgradeChainIntegrationTest {

    private static final List<String> UPGRADERS = List.of(
            "rmb.domain.accessctl.SeedAccessControl",
            "rmb.domain.accessctl.SeedOrganizationCatalog",
            "rmb.domain.accessctl.SeedAuthorderCatalog");

    @Test
    void freshDatabaseReachesTargetAndRepeatedRefreshDoesNotReplay() {
        String url = databaseUrl();
        try (var context = openContext(url, true, false)) {
            JdbcTemplate jdbc = jdbc(url);
            assertCatalog(context);
            assertEquals("V_0_3", version(jdbc));
            assertEquals(7, historyIds(jdbc).size());
            assertTrue(context.getBeansOfType(UpgradeApplicationListener.class).isEmpty());
            assertEquals(1, context.getBeansOfType(UpgradeChainConvergence.class).size());
            List<String> history = historyIds(jdbc);

            context.publishEvent(new ContextRefreshedEvent(context));

            assertEquals(history, historyIds(jdbc));
            assertEquals("V_0_3", version(jdbc));
            assertCatalog(context);
        }
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 1, 2, 3})
    void restartUpgradesOnlyMissingSuffix(int completed) {
        String url = databaseUrl();
        preparePrefix(url, completed);
        List<String> previousHistory = historyIds(jdbc(url));

        try (var context = openContext(url, false, false)) {
            assertEquals("V_0_3", version(jdbc(url)));
            assertEquals(7, historyIds(jdbc(url)).size());
            assertTrue(historyIds(jdbc(url)).containsAll(previousHistory));
            assertCatalog(context);
        }
    }

    @Test
    void disabledProfileHasNoUpgradeEntryAndDoesNotInitializeState() {
        String url = databaseUrl();
        try (var context = openContext(url, true, true)) {
            assertTrue(context.getBeansOfType(UpgradeApplicationListener.class).isEmpty());
            assertTrue(context.getBeansOfType(UpgradeChainConvergence.class).isEmpty());
            assertEquals(0, jdbc(url).queryForObject("select count(*) from upsystemupdatestatus", Integer.class));
            assertTrue(historyIds(jdbc(url)).isEmpty());
            assertNull(context.getBean(RbacService.class).findAction("accessctl", "configure"));
        }
    }

    @Test
    void failureRollsBackEntireAttemptAndRestartCanRecover() {
        String url = databaseUrl();
        preparePrefix(url, 1);
        List<String> previousHistory = historyIds(jdbc(url));
        try (var context = configuredContext(url, false, false)) {
            context.getBeanFactory().addBeanPostProcessor(new BeanPostProcessor() {
                @Override
                public Object postProcessAfterInitialization(Object bean, String name) {
                    if (UPGRADERS.get(2).equals(name)) {
                        return (IUpgrader) () -> {
                            ((IUpgrader) bean).doUpgrade();
                            throw new IllegalStateException("injected upgrade failure");
                        };
                    }
                    return bean;
                }
            });
            RuntimeException failure = assertThrows(RuntimeException.class, context::refresh);
            assertTrue(hasMessage(failure, "injected upgrade failure"));
        }

        assertEquals("V_0_1", version(jdbc(url)));
        assertEquals(previousHistory, historyIds(jdbc(url)));
        try (var inspection = openContext(url, false, true)) {
            RbacService rbac = inspection.getBean(RbacService.class);
            assertNotNull(rbac.findAction("accessctl", "configure"));
            assertNull(rbac.findAction("organization", "manageEmployee"));
            assertNull(rbac.findAction("authorder", "registerDirect"));
        }
        try (var restarted = openContext(url, false, false)) {
            assertEquals("V_0_3", version(jdbc(url)));
            assertEquals(7, historyIds(jdbc(url)).size());
            assertTrue(historyIds(jdbc(url)).containsAll(previousHistory));
            assertCatalog(restarted);
        }
    }

    @Test
    void versionAdvanceWithoutStepRecordsFailsAndRollsBack() {
        String url = databaseUrl();
        preparePrefix(url, 1);
        List<String> previousHistory = historyIds(jdbc(url));
        try (var context = configuredContext(url, false, false)) {
            context.getBeanFactory().addBeanPostProcessor(new BeanPostProcessor() {
                @Override
                public Object postProcessAfterInitialization(Object bean, String name) {
                    if (UPGRADERS.get(2).equals(name)) {
                        return (IUpgrader) () -> context.getBean(UpdateServie.class)
                                .upgraderCommited("V_0_2", "V_0_3");
                    }
                    return bean;
                }
            });
            RuntimeException failure = assertThrows(RuntimeException.class, context::refresh);
            assertTrue(hasMessage(failure, "Inconsistent upgrade history"));
        }
        assertEquals("V_0_1", version(jdbc(url)));
        assertEquals(previousHistory, historyIds(jdbc(url)));
    }

    @Test
    void targetVersionWithMissingHistoryRefusesStartupWithoutRepairingRecords() {
        String url = databaseUrl();
        preparePrefix(url, 3);
        jdbc(url).update("delete from upupdatestaterecord where updaterTag = ?", "seedExpenseClaimantRole");
        List<String> previousHistory = historyIds(jdbc(url));
        assertEquals(6, previousHistory.size());

        try (var context = configuredContext(url, false, false)) {
            RuntimeException failure = assertThrows(RuntimeException.class, context::refresh);
            assertTrue(hasMessage(failure, "SeedAuthorderCatalog.seedExpenseClaimantRole"));
        }
        assertEquals("V_0_3", version(jdbc(url)));
        assertEquals(previousHistory, historyIds(jdbc(url)));
    }

    @Test
    void duplicatedHistoryRefusesStartupBeforeNextUpgrade() {
        String url = databaseUrl();
        preparePrefix(url, 1);
        try (var fixture = openContext(url, false, true)) {
            fixture.getBean(UpdateServie.class)
                    .updaterCommited("SeedAccessControl", "V_0_0", "registerAccessControlCatalog");
        }
        List<String> previousHistory = historyIds(jdbc(url));
        try (var context = configuredContext(url, false, false)) {
            RuntimeException failure = assertThrows(RuntimeException.class, context::refresh);
            assertTrue(hasMessage(failure, "expected one record, found 2"));
        }
        assertEquals("V_0_1", version(jdbc(url)));
        assertEquals(previousHistory, historyIds(jdbc(url)));
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 3})
    void inactiveDuplicateDoesNotInvalidateActiveHistory(int completed) {
        String url = databaseUrl();
        preparePrefix(url, completed);
        jdbc(url).update("update upupdatestaterecord set active = 0 where updaterTag = ?",
                "registerAccessControlCatalog");
        try (var fixture = openContext(url, false, true)) {
            fixture.getBean(UpdateServie.class)
                    .updaterCommited("SeedAccessControl", "V_0_0", "registerAccessControlCatalog");
        }
        List<String> previousHistory = historyIds(jdbc(url));

        try (var context = openContext(url, false, false)) {
            assertEquals("V_0_3", version(jdbc(url)));
            assertEquals(8, historyIds(jdbc(url)).size());
            assertTrue(historyIds(jdbc(url)).containsAll(previousHistory));
            assertCatalog(context);
        }
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 3})
    void inactiveRecordCannotStandInForCompletedStep(int completed) {
        String url = databaseUrl();
        preparePrefix(url, completed);
        jdbc(url).update("update upupdatestaterecord set active = 0 where updaterTag = ?",
                "registerAccessControlCatalog");
        List<String> previousHistory = historyIds(jdbc(url));

        try (var context = configuredContext(url, false, false)) {
            RuntimeException failure = assertThrows(RuntimeException.class, context::refresh);
            assertTrue(hasMessage(failure, "expected one record, found 0"));
        }
        assertEquals("V_0_" + completed, version(jdbc(url)));
        assertEquals(previousHistory, historyIds(jdbc(url)));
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
        RbacService rbac = context.getBean(RbacService.class);
        assertNotNull(rbac.findAction("accessctl", "configure"));
        assertNotNull(rbac.findAction("accessctl", "manageAccount"));
        assertNotNull(rbac.findAction("accessctl", "bindIdentity"));
        assertNotNull(rbac.findAction("organization", "manageEmployee"));
        assertNotNull(rbac.findAction("authorder", "registerDirect"));
        assertNotNull(rbac.findRole("permission-admin"));
        assertNotNull(rbac.findRole("organization-admin"));
        assertNotNull(rbac.findRole("expense-claimant"));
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
        var context = new AnnotationConfigApplicationContext();
        if (disabled) {
            context.getEnvironment().setActiveProfiles("nodbupdate");
        }
        context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("test-database", Map.of(
                "db.driver", "org.hsqldb.jdbcDriver", "db.url", url, "db.user", "sa", "db.password", "",
                "db.ddl", create ? "create" : "validate")));
        context.register(TestContext.class);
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

    @TestConfiguration(proxyBeanMethods = false)
    @ImportResource("classpath:app-context.xml")
    @Import({UpgradeChainConvergence.class, SessionSystemUserService.class})
    static class TestContext {
        @Bean
        static PropertySourcesPlaceholderConfigurer placeholders() {
            return new PropertySourcesPlaceholderConfigurer();
        }
    }
}
