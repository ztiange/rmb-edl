package rmb.app.config;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationContext;
import org.springframework.context.ApplicationListener;
import org.springframework.context.annotation.Profile;
import org.springframework.context.event.ContextRefreshedEvent;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import edu.fudan.langlab.domain.updater.IUpgrader;
import edu.fudan.langlab.domain.updater.UpdateServie;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;

@Component
@Profile("!nodbupdate")
@Order(Ordered.HIGHEST_PRECEDENCE)
public class UpgradeChainConvergence implements ApplicationListener<ContextRefreshedEvent> {

    private static final Logger log = LoggerFactory.getLogger(UpgradeChainConvergence.class);
    private static final List<String> VERSIONS = List.of("V_0_0", "V_0_1", "V_0_2", "V_0_3");
    private static final String TARGET_VERSION = "V_0_3";
    // 旧 IUpgrader 不暴露元数据；此清单必须与 access-catalog.edl 的升级声明同步。
    private static final List<CatalogUpgrade> UPGRADES = List.of(
            new CatalogUpgrade("SeedAccessControl", List.of("registerAccessControlCatalog", "seedPermissionAdminRole")),
            new CatalogUpgrade("SeedOrganizationCatalog", List.of("registerOrganizationCatalog",
                    "seedOrganizationAdminRole", "extendPermissionAdminWithIdentityBinding")),
            new CatalogUpgrade("SeedAuthorderCatalog", List.of("registerAuthorderCatalog", "seedExpenseClaimantRole")));

    private final ApplicationContext applicationContext;
    private final Map<String, IUpgrader> upgraders;
    private final UpdateServie updateService;
    private final TransactionTemplate transaction;

    @PersistenceContext
    private EntityManager entityManager;

    public UpgradeChainConvergence(ApplicationContext applicationContext, Map<String, IUpgrader> upgraders,
            UpdateServie updateService, PlatformTransactionManager transactionManager) {
        this.applicationContext = applicationContext;
        this.upgraders = upgraders;
        this.updateService = updateService;
        this.transaction = new TransactionTemplate(transactionManager);
        this.transaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    @Override
    public void onApplicationEvent(ContextRefreshedEvent event) {
        if (event.getApplicationContext() != applicationContext) {
            return;
        }
        validateUpgraders();
        transaction.executeWithoutResult(status -> {
            String version = currentVersion();
            if (version == null || !VERSIONS.contains(version)) {
                throw new IllegalStateException("Unsupported database upgrade version " + version
                        + "; expected one of " + VERSIONS + ", target " + TARGET_VERSION);
            }
            int completed = VERSIONS.indexOf(version);
            for (int i = 0; i < completed; i++) {
                validateHistory(i);
            }
            for (int i = completed; i < UPGRADES.size(); i++) {
                CatalogUpgrade upgrade = UPGRADES.get(i);
                upgraders.get(upgrade.beanName()).doUpgrade();
                String expected = VERSIONS.get(i + 1);
                String actual = currentVersion();
                if (!expected.equals(actual)) {
                    throw new IllegalStateException("Upgrade " + upgrade.name() + " expected " + expected
                            + " but reached " + actual + "; target " + TARGET_VERSION);
                }
                validateHistory(i);
            }
            if (!TARGET_VERSION.equals(currentVersion())) {
                throw new IllegalStateException("Database upgrade did not reach target " + TARGET_VERSION);
            }
        });
        log.info("Database upgrades verified at {}", TARGET_VERSION);
    }

    private void validateUpgraders() {
        Set<String> expected = UPGRADES.stream().map(CatalogUpgrade::beanName).collect(Collectors.toSet());
        for (String name : expected) {
            if (!upgraders.containsKey(name)) {
                throw new IllegalStateException("Missing upgrade " + name + "; target " + TARGET_VERSION);
            }
        }
        for (String name : upgraders.keySet()) {
            if (!expected.contains(name) && !"edu.fudan.langlab.domain.updater.UPInit".equals(name)) {
                throw new IllegalStateException("Unregistered upgrade " + name
                        + "; update the RMB upgrade chain before startup");
            }
        }
    }

    private void validateHistory(int index) {
        CatalogUpgrade upgrade = UPGRADES.get(index);
        for (String step : upgrade.steps()) {
            long count = entityManager.createQuery("""
                    select count(r) from UPUpdateStateRecordImpl r
                    where r.upgrader = :upgrader and r.fromVersionTag = :version and r.updaterTag = :step
                        and r.active = 1
                    """, Long.class)
                    .setParameter("upgrader", upgrade.name())
                    .setParameter("version", VERSIONS.get(index))
                    .setParameter("step", step)
                    .getSingleResult();
            if (count != 1) {
                throw new IllegalStateException("Inconsistent upgrade history for " + upgrade.name() + "." + step
                        + " from " + VERSIONS.get(index) + ": expected one record, found " + count);
            }
        }
    }

    private String currentVersion() {
        return updateService.getSystemUpdateStatus().getCurVersion();
    }

    private record CatalogUpgrade(String name, List<String> steps) {
        String beanName() {
            return "rmb.domain.accessctl." + name;
        }
    }
}
