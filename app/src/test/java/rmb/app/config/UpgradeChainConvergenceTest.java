package rmb.app.config;

import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.params.provider.Arguments.arguments;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.InOrder;
import org.springframework.context.ApplicationContext;
import org.springframework.context.event.ContextRefreshedEvent;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.SimpleTransactionStatus;

import edu.fudan.langlab.domain.updater.IUpgrader;
import edu.fudan.langlab.domain.updater.UPSystemUpdateStatus;
import edu.fudan.langlab.domain.updater.UpdateServie;
import jakarta.persistence.EntityManager;
import jakarta.persistence.TypedQuery;

class UpgradeChainConvergenceTest {

    private static final String PREFIX = "rmb.domain.accessctl.";
    private static final String[] VERSIONS = {"V_0_0", "V_0_1", "V_0_2", "V_0_3"};
    private static final List<String> NAMES = List.of(
            "SeedAccessControl", "SeedOrganizationCatalog", "SeedAuthorderCatalog");

    private final ApplicationContext context = mock(ApplicationContext.class);
    private final UpdateServie updateService = mock(UpdateServie.class);
    private final UPSystemUpdateStatus state = mock(UPSystemUpdateStatus.class);
    private final PlatformTransactionManager transactionManager = mock(PlatformTransactionManager.class);
    private final SimpleTransactionStatus transactionStatus = new SimpleTransactionStatus();
    private final EntityManager entityManager = mock(EntityManager.class);
    @SuppressWarnings("unchecked")
    private final TypedQuery<Long> history = mock(TypedQuery.class);
    private final List<IUpgrader> upgrades = List.of(
            mock(IUpgrader.class), mock(IUpgrader.class), mock(IUpgrader.class));
    private final IUpgrader init = mock(IUpgrader.class);
    private final Map<String, IUpgrader> registered = new LinkedHashMap<>();
    private UpgradeChainConvergence convergence;

    @BeforeEach
    void setUp() {
        for (int index : new int[] {2, 0, 1}) {
            registered.put(PREFIX + NAMES.get(index), upgrades.get(index));
        }
        when(updateService.getSystemUpdateStatus()).thenReturn(state);
        when(transactionManager.getTransaction(any(TransactionDefinition.class))).thenReturn(transactionStatus);
        when(entityManager.createQuery(anyString(), eq(Long.class))).thenReturn(history);
        when(history.setParameter(anyString(), any())).thenReturn(history);
        when(history.getSingleResult()).thenReturn(1L);
        convergence = new UpgradeChainConvergence(context, registered, updateService, transactionManager);
        ReflectionTestUtils.setField(convergence, "entityManager", entityManager);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void executesInCatalogOrderInOneNewTransactionRegardlessOfRegistrationOrder(boolean includeInit) {
        if (includeInit) {
            registered.put("edu.fudan.langlab.domain.updater.UPInit", init);
        }
        versions("V_0_0", "V_0_1", "V_0_2", "V_0_3");

        refresh();

        InOrder order = inOrder(transactionManager, upgrades.get(0), upgrades.get(1), upgrades.get(2));
        order.verify(transactionManager).getTransaction(argThat(
                definition -> definition.getPropagationBehavior() == TransactionDefinition.PROPAGATION_REQUIRES_NEW));
        for (IUpgrader upgrade : upgrades) {
            order.verify(upgrade).doUpgrade();
        }
        order.verify(transactionManager).commit(transactionStatus);
        verifyNoMoreInteractions(transactionManager);
        verifyNoMoreInteractions(upgrades.toArray());
        verifyNoInteractions(init);
        verifyCompleteHistory();
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 2})
    void intermediateVersionExecutesOnlyRemainingSegments(int completed) {
        versions(VERSIONS[completed], Arrays.copyOfRange(VERSIONS, completed + 1, VERSIONS.length));

        refresh();

        InOrder order = inOrder(upgrades.toArray());
        for (int index = 0; index < upgrades.size(); index++) {
            if (index < completed) {
                verifyNoInteractions(upgrades.get(index));
            } else {
                order.verify(upgrades.get(index)).doUpgrade();
            }
        }
        verifyNoMoreInteractions(upgrades.toArray());
        verifyCompleteHistory();
        verifyCommitted();
    }

    @Test
    void targetVersionChecksHistoryWithoutExecutingUpgrades() {
        versions("V_0_3");

        refresh();

        verifyNoInteractions(upgrades.toArray());
        verifyCompleteHistory();
        verifyCommitted();
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"unknown", "", "V_0_4", "V_1_0"})
    void unsupportedVersionIsRejectedBeforeAnyUpgrade(String version) {
        versions(version);

        IllegalStateException failure = assertThrows(IllegalStateException.class, this::refresh);

        assertTrue(failure.getMessage().contains("Unsupported database upgrade version " + version));
        verifyNoInteractions(upgrades.toArray());
        verifyNoInteractions(entityManager);
        verifyRolledBack();
    }

    @ParameterizedTest
    @ValueSource(strings = {"SeedAccessControl", "SeedOrganizationCatalog", "SeedAuthorderCatalog"})
    void missingSegmentIncludingLastIsRejectedBeforeTransaction(String name) {
        registered.remove(PREFIX + name);

        IllegalStateException failure = assertThrows(IllegalStateException.class, this::refresh);

        assertTrue(failure.getMessage().contains("Missing upgrade " + PREFIX + name));
        verifyNoInteractions(upgrades.toArray());
        verifyNoInteractions(transactionManager, updateService, entityManager);
    }

    @ParameterizedTest
    @ValueSource(strings = {"rmb.domain.accessctl.UnexpectedUpgrade", "SeedAccessControl", "UPInit"})
    void unknownUpgraderOrNonFqnAliasIsRejectedBeforeTransaction(String name) {
        IUpgrader unknown = mock(IUpgrader.class);
        registered.put(name, unknown);

        IllegalStateException failure = assertThrows(IllegalStateException.class, this::refresh);

        assertTrue(failure.getMessage().contains("Unregistered upgrade " + name));
        verifyNoInteractions(upgrades.toArray());
        verifyNoInteractions(unknown, transactionManager, updateService, entityManager);
    }

    @ParameterizedTest
    @CsvSource(value = {
            "0,V_0_0", "0,V_0_2", "0,NULL",
            "1,V_0_1", "1,V_0_3", "1,unknown",
            "2,V_0_2", "2,V_0_1", "2,V_0_4"
    }, nullValues = "NULL")
    void stalledOrWrongSegmentVersionRejectsAndSkipsLaterSegments(int segment, String actual) {
        versions(VERSIONS[segment], actual);

        IllegalStateException failure = assertThrows(IllegalStateException.class, this::refresh);

        assertTrue(failure.getMessage().contains("Upgrade " + NAMES.get(segment)
                + " expected " + VERSIONS[segment + 1] + " but reached " + actual));
        verify(upgrades.get(segment)).doUpgrade();
        for (int index = 0; index < upgrades.size(); index++) {
            if (index != segment) {
                verifyNoInteractions(upgrades.get(index));
            }
        }
        verifyNoMoreInteractions(upgrades.toArray());
        verifyRolledBack();
    }

    @ParameterizedTest
    @MethodSource("inconsistentHistories")
    void missingOrDuplicateNewStepHistoryRejectsAndSkipsLaterSegments(int step, long count) {
        versions("V_0_0", "V_0_1", "V_0_2", "V_0_3");
        historyFailsAt(step, count);

        IllegalStateException failure = assertThrows(IllegalStateException.class, this::refresh);

        assertTrue(failure.getMessage().contains("expected one record, found " + count));
        int failedSegment = step < 2 ? 0 : step < 5 ? 1 : 2;
        for (int index = 0; index < upgrades.size(); index++) {
            if (index <= failedSegment) {
                verify(upgrades.get(index)).doUpgrade();
            } else {
                verifyNoInteractions(upgrades.get(index));
            }
        }
        verifyNoMoreInteractions(upgrades.toArray());
        verify(history, times(step + 1)).getSingleResult();
        verifyRolledBack();
    }

    @ParameterizedTest
    @MethodSource("inconsistentHistories")
    void missingOrDuplicateExistingStepHistoryRejectsWithoutExecutingUpgrades(int step, long count) {
        int completed = step < 2 ? 1 : step < 5 ? 2 : 3;
        versions(VERSIONS[completed]);
        historyFailsAt(step, count);

        IllegalStateException failure = assertThrows(IllegalStateException.class, this::refresh);

        assertTrue(failure.getMessage().contains("expected one record, found " + count));
        verifyNoInteractions(upgrades.toArray());
        verify(history, times(step + 1)).getSingleResult();
        verifyRolledBack();
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 1, 2})
    void upgraderExceptionPropagatesAndStopsTheChain(int failedSegment) {
        versions("V_0_0", "V_0_1", "V_0_2", "V_0_3");
        RuntimeException cause = new RuntimeException("upgrade failed");
        doThrow(cause).when(upgrades.get(failedSegment)).doUpgrade();

        assertSame(cause, assertThrows(RuntimeException.class, this::refresh));

        for (int index = 0; index < upgrades.size(); index++) {
            if (index <= failedSegment) {
                verify(upgrades.get(index)).doUpgrade();
            } else {
                verifyNoInteractions(upgrades.get(index));
            }
        }
        verifyNoMoreInteractions(upgrades.toArray());
        verify(state, times(failedSegment + 1)).getCurVersion();
        verifyRolledBack();
    }

    @Test
    void childContextEventIsIgnoredEvenWhenRegistrationIsInvalid() {
        ApplicationContext child = mock(ApplicationContext.class);
        when(child.getParent()).thenReturn(context);
        registered.clear();

        convergence.onApplicationEvent(new ContextRefreshedEvent(child));

        verifyNoInteractions(upgrades.toArray());
        verifyNoInteractions(transactionManager, updateService, entityManager);
    }

    private static Stream<Arguments> inconsistentHistories() {
        return IntStream.range(0, 7).boxed()
                .flatMap(step -> Stream.of(arguments(step, 0L), arguments(step, 2L)));
    }

    private void versions(String first, String... following) {
        when(state.getCurVersion()).thenReturn(first, following);
    }

    private void historyFailsAt(int step, long count) {
        Long[] results = new Long[step + 1];
        Arrays.fill(results, 1L);
        results[step] = count;
        when(history.getSingleResult()).thenReturn(results[0], Arrays.copyOfRange(results, 1, results.length));
    }

    private void refresh() {
        convergence.onApplicationEvent(new ContextRefreshedEvent(context));
    }

    private void verifyCompleteHistory() {
        InOrder order = inOrder(history);
        verifyHistory(order, "SeedAccessControl", "V_0_0",
                "registerAccessControlCatalog", "seedPermissionAdminRole");
        verifyHistory(order, "SeedOrganizationCatalog", "V_0_1",
                "registerOrganizationCatalog", "seedOrganizationAdminRole", "extendPermissionAdminWithIdentityBinding");
        verifyHistory(order, "SeedAuthorderCatalog", "V_0_2",
                "registerAuthorderCatalog", "seedExpenseClaimantRole");
        verifyNoMoreInteractions(history);
        verify(entityManager, times(7)).createQuery(anyString(), eq(Long.class));
    }

    private void verifyHistory(InOrder order, String upgrader, String version, String... steps) {
        for (String step : steps) {
            order.verify(history).setParameter("upgrader", upgrader);
            order.verify(history).setParameter("version", version);
            order.verify(history).setParameter("step", step);
            order.verify(history).getSingleResult();
        }
    }

    private void verifyCommitted() {
        verify(transactionManager).getTransaction(argThat(
                definition -> definition.getPropagationBehavior() == TransactionDefinition.PROPAGATION_REQUIRES_NEW));
        verify(transactionManager).commit(transactionStatus);
        verifyNoMoreInteractions(transactionManager);
    }

    private void verifyRolledBack() {
        verify(transactionManager).getTransaction(argThat(
                definition -> definition.getPropagationBehavior() == TransactionDefinition.PROPAGATION_REQUIRES_NEW));
        verify(transactionManager).rollback(transactionStatus);
        verifyNoMoreInteractions(transactionManager);
    }
}
