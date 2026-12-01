package rmb.app.reimbursement;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.util.Date;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import rmb.app.core.reimbursement.DirectFilingCommands;
import rmb.app.core.reimbursement.ExpenseEntryCommands;
import rmb.app.core.reimbursement.FilingEvidenceCommands;
import rmb.app.core.reimbursement.FilingLines;
import rmb.domain.evidence.Invoice;
import rmb.domain.evidence.InvoiceDAO;
import rmb.domain.external.TaxVerifyFixtureDAO;
import rmb.domain.organization.DutyAssignmentDAO;
import rmb.domain.organization.DutyCode;
import rmb.domain.organization.Employee;
import rmb.domain.organization.EmployeeDAO;
import rmb.domain.organization.EmployeeService;
import rmb.domain.reimbursement.ExpenseEntry;
import rmb.domain.reimbursement.ReimbursementOrder;
import rmb.domain.reimbursement.ReimbursementOrderDAO;
import rmb.domain.reimbursement.integration.InvoiceReceiptService;

/**
 * 跨进程共用的数据库锁协议。
 *
 * 本测试不使用测试级事务，确保示例数据与竞争操作分别提交，能真实看到另一连接上的行锁等待。
 */
@SpringBootTest(properties = {
        "db.url=jdbc:hsqldb:mem:rmb-evidence-concurrency;DB_CLOSE_DELAY=-1",
        "db.ddl=create",
        "app.dev.seed=false"
})
class FilingEvidenceConcurrencyTest {

    private static final String INVOICE_SOURCE = "rmb.domain.evidence.Invoice";

    private TransactionTemplate transactionTemplate;

    @Autowired
    private PlatformTransactionManager transactionManager;

    @Autowired
    private EntityManager entityManager;

    @Autowired
    private EmployeeService employeeService;

    @Autowired
    private EmployeeDAO employeeDAO;

    @Autowired
    private DirectFilingCommands directCommands;

    @Autowired
    private ExpenseEntryCommands entryCommands;

    @Autowired
    private FilingEvidenceCommands evidenceCommands;

    @Autowired
    private ReimbursementOrderDAO orderDAO;

    @Autowired
    private InvoiceDAO invoiceDAO;

    @Autowired
    private TaxVerifyFixtureDAO taxVerifyDAO;

    @Autowired
    private InvoiceReceiptService receiptService;

    @Autowired
    private DutyAssignmentDAO dutyDAO;

    @BeforeEach
    void setUpTransactions() {
        transactionTemplate = new TransactionTemplate(transactionManager);
    }

    @Test
    void serializesSelectionOnEvidenceRowSoOnlyOneOrderCanClaimIt() throws Exception {
        // 1. 提交两名草稿与一张已准入票据；两个草稿属于同一员工
        CrossOrderFixture fixture = transactionTemplate.execute(status -> {
            employeeService.createEmployee("C1001", "并发用户", "6222-C1001", "并发用户");
            Employee employee = employeeDAO.findByEmployeeId("C1001");
            ReimbursementOrder first = directCommands.create(employee, "第一张", "CC-CONCURRENT");
            ReimbursementOrder second = directCommands.create(employee, "第二张", "CC-CONCURRENT");
            taxVerifyDAO.create("CONCURRENT-INVOICE", true);
            Invoice invoice = receiptService.receiveAndCheck(employee, "CONCURRENT-INVOICE", "0443",
                    new Date(), new BigDecimal("100"), "CNY", "示例公司", "91310000TEST", new Date());
            return new CrossOrderFixture(first.getId(), second.getId(), invoice.getId());
        });

        ExecutorService executor = Executors.newFixedThreadPool(2);
        CountDownLatch evidenceLocked = new CountDownLatch(1);
        CountDownLatch releaseEvidence = new CountDownLatch(1);
        try {
            // 2. 另一连接先锁住票据行，模拟一个正在提交的选入事务
            Future<?> holder = executor.submit(() -> transactionTemplate.executeWithoutResult(status -> {
                Invoice invoice = invoiceDAO.findById(fixture.invoiceId());
                entityManager.lock(invoice, LockModeType.PESSIMISTIC_WRITE);
                evidenceLocked.countDown();
                await(releaseEvidence);
            }));
            if (!evidenceLocked.await(5, TimeUnit.SECONDS)) {
                holder.get(1, TimeUnit.SECONDS);
                throw new AssertionError("票据锁持有事务未按时启动");
            }

            // 3. 第一张选入在票据锁上等待，证明检查与写入落在数据库临界区内
            CompletableFuture<Void> firstSelection = selectAsync(
                    executor, fixture, fixture.firstOrderId());
            assertThrows(TimeoutException.class, () -> firstSelection.get(300, TimeUnit.MILLISECONDS));
            releaseEvidence.countDown();
            firstSelection.get(5, TimeUnit.SECONDS);
            holder.get(5, TimeUnit.SECONDS);

            // 4. 第一张已提交后，第二张相同选入被占用门禁拒绝
            ExecutionException rejected = assertThrows(ExecutionException.class,
                    () -> selectAsync(executor, fixture, fixture.secondOrderId()).get(5, TimeUnit.SECONDS));
            assertTrue(errorText(rejected).contains("已被其他未作废报销单选入"));

            // 5. 新事务回读：只有第一张持久保存了契约快照，凭证占用只指向该单
            transactionTemplate.executeWithoutResult(status -> {
                ReimbursementOrder first = orderDAO.findById(fixture.firstOrderId());
                ReimbursementOrder second = orderDAO.findById(fixture.secondOrderId());
                Invoice invoice = invoiceDAO.findById(fixture.invoiceId());
                assertEquals(1, first.getSelectedEvidences().size());
                assertEquals(INVOICE_SOURCE,
                        first.getSelectedEvidences().iterator().next().getSource());
                assertEquals(0, first.getSelectedEvidences().iterator().next().getFaceAmount()
                        .compareTo(invoice.getFaceAmount()));
                assertTrue(second.getSelectedEvidences().isEmpty());
                assertTrue(Boolean.TRUE.equals(orderDAO.isEvidenceOccupied(
                        invoice.getId(), INVOICE_SOURCE)));
                assertTrue(Boolean.TRUE.equals(orderDAO.isEvidenceOccupiedByOther(
                        invoice.getId(), INVOICE_SOURCE, fixture.secondOrderId())));
            });
        } finally {
            releaseEvidence.countDown();
            executor.shutdownNow();
        }
    }

    // 同一报销单的提交与材料变更先争抢报销单行锁，只能形成两种合法串行结果：
    // 材料先变更则提交被业务门禁拒绝；提交先成功则后续材料变更被草稿门禁拒绝。
    @Test
    void serializesSubmitWithEverySameOrderMaterialMutation() throws Exception {
        int index = 0;
        for (Mutation mutation : Mutation.values()) {
            SameOrderFixture fixture = createPairedFixture(index++, mutation);
            assertSubmitSerializesWithMutation(fixture, mutation);
        }
    }

    private CompletableFuture<Void> selectAsync(ExecutorService executor, CrossOrderFixture fixture, long orderId) {
        return CompletableFuture.runAsync(() -> transactionTemplate.executeWithoutResult(status -> {
            Employee employee = employeeDAO.findByEmployeeId("C1001");
            evidenceCommands.selectDirect(employee, orderId, fixture.invoiceId());
        }), executor);
    }

    private SameOrderFixture createPairedFixture(int index, Mutation mutation) {
        return transactionTemplate.execute(status -> {
            String suffix = index + "-" + mutation.name();
            String employeeId = "C2" + index;
            String approverId = "CA" + index;
            String costCenter = "CC-CONCURRENT-SUBMIT-" + index;
            String employeeName = "并发表单人" + index;

            // 1. 建立申请人、审批职责和已准入票据
            employeeService.createEmployee(employeeId, employeeName, "6222-" + employeeId, employeeName);
            employeeService.createEmployee(approverId, "并发审批人" + index, null, null);
            dutyDAO.assign(DutyCode.financeApproval, approverId);
            Employee employee = employeeDAO.findByEmployeeId(employeeId);
            String invoiceNo = "CONCURRENT-SUBMIT-" + suffix;
            taxVerifyDAO.create(invoiceNo, true);
            Invoice invoice = receiptService.receiveAndCheck(employee, invoiceNo, "0443",
                    new Date(), new BigDecimal("100"), "CNY", "示例公司", "91310000TEST", new Date());

            // 2. 草稿内登记消费、选入票据并完成唯一一次配对
            ReimbursementOrder order = directCommands.create(employee, "并发提交" + index, costCenter);
            ExpenseEntry entry = entryCommands.register(employee, order.getId(),
                    new ExpenseEntryCommands.EntryInput(new Date(), new BigDecimal("100"),
                            "差旅", "交通", "支付宝"));
            evidenceCommands.selectDirect(employee, order.getId(), invoice.getId());
            directCommands.save(employee, order.getId(), "并发提交" + index, costCenter,
                    List.of(new FilingLines.LineInput(entry.getId(), List.of(invoice.getId()),
                            new BigDecimal("100"))));

            ReimbursementOrder reloaded = orderDAO.findById(order.getId());
            return new SameOrderFixture(order.getId(), invoice.getId(), employeeId, costCenter,
                    entry.getId(), reloaded.getLines().iterator().next().getId());
        });
    }

    private void assertSubmitSerializesWithMutation(SameOrderFixture fixture, Mutation mutation) throws Exception {
        ExecutorService executor = Executors.newFixedThreadPool(3);
        CountDownLatch orderLocked = new CountDownLatch(1);
        CountDownLatch releaseOrder = new CountDownLatch(1);
        try {
            // 1. 另一连接先锁住报销单，模拟已经获得写锁的材料事务
            Future<?> holder = executor.submit(() -> transactionTemplate.executeWithoutResult(status -> {
                ReimbursementOrder order = orderDAO.findById(fixture.orderId());
                entityManager.lock(order, LockModeType.PESSIMISTIC_WRITE);
                orderLocked.countDown();
                await(releaseOrder);
            }));
            if (!orderLocked.await(5, TimeUnit.SECONDS)) {
                holder.get(1, TimeUnit.SECONDS);
                throw new AssertionError("报销单锁持有事务未按时启动");
            }

            // 2. 提交与指定材料变更同时排队；两者都先争抢同一张单的写锁
            CompletableFuture<Attempt> submitAttempt = attemptAsync(executor,
                    () -> submit(fixture));
            assertThrows(TimeoutException.class, () -> submitAttempt.get(300, TimeUnit.MILLISECONDS));
            CompletableFuture<Attempt> mutationAttempt = attemptAsync(executor,
                    () -> mutate(fixture, mutation));
            assertThrows(TimeoutException.class, () -> mutationAttempt.get(300, TimeUnit.MILLISECONDS));
            releaseOrder.countDown();
            holder.get(5, TimeUnit.SECONDS);

            // 3. 写锁释放后，只允许一条先完整执行，另一条基于其后状态被拒绝
            Attempt submitted = submitAttempt.get(5, TimeUnit.SECONDS);
            Attempt mutated = mutationAttempt.get(5, TimeUnit.SECONDS);
            assertNotEquals(submitted.succeeded(), mutated.succeeded());
            assertTrue(submitted.succeeded() || submitted.error() != null);
            assertTrue(mutated.succeeded() || mutated.error() != null);

            // 4. 新事务回读最终状态：成功者与持久化状态一致，失败者没有留下半次操作
            transactionTemplate.executeWithoutResult(status -> {
                ReimbursementOrder order = orderDAO.findById(fixture.orderId());
                assertEquals(submitted.succeeded(), Boolean.TRUE.equals(order.isSubmitted()));
                if (submitted.succeeded()) {
                    assertTrue(order.getSelectedEvidences().size() == 1);
                    assertTrue(order.getLines().size() == 1);
                    assertEquals(1, order.getLines().iterator().next().getPairedEvidences().size());
                } else {
                    switch (mutation) {
                    case UNPAIR:
                        assertTrue(order.isDraft());
                        assertEquals(1, order.getSelectedEvidences().size());
                        assertEquals(1, order.getLines().size());
                        assertTrue(order.getLines().iterator().next().getPairedEvidences().isEmpty());
                        break;
                    case REMOVE:
                        assertTrue(order.isDraft());
                        assertTrue(order.getSelectedEvidences().isEmpty());
                        assertEquals(1, order.getLines().size());
                        assertTrue(order.getLines().iterator().next().getPairedEvidences().isEmpty());
                        break;
                    case SAVE:
                        assertTrue(order.isDraft());
                        assertEquals(1, order.getSelectedEvidences().size());
                        assertTrue(order.getLines().isEmpty());
                        break;
                    case ABANDON:
                        assertTrue(order.isAbandoned());
                        assertTrue(order.getSelectedEvidences().isEmpty());
                        assertTrue(order.getLines().isEmpty());
                        break;
                    default:
                        throw new AssertionError("未覆盖的材料变更：" + mutation);
                    }
                }
            });
        } finally {
            releaseOrder.countDown();
            executor.shutdownNow();
        }
    }

    private void submit(SameOrderFixture fixture) {
        Employee employee = employeeDAO.findByEmployeeId(fixture.employeeId());
        directCommands.submit(employee, fixture.orderId());
    }

    private void mutate(SameOrderFixture fixture, Mutation mutation) {
        Employee employee = employeeDAO.findByEmployeeId(fixture.employeeId());
        switch (mutation) {
        case UNPAIR:
            evidenceCommands.unpairDirect(employee, fixture.orderId(), fixture.lineId(), fixture.invoiceId());
            break;
        case REMOVE:
            evidenceCommands.removeDirect(employee, fixture.orderId(), fixture.invoiceId());
            break;
        case SAVE:
            directCommands.save(employee, fixture.orderId(), "并发表单已改", fixture.costCenter(), List.of());
            break;
        case ABANDON:
            directCommands.abandon(employee, fixture.orderId(), "并发作废");
            break;
        default:
            throw new AssertionError("未覆盖的材料变更：" + mutation);
        }
    }

    private CompletableFuture<Attempt> attemptAsync(ExecutorService executor, Runnable action) {
        return CompletableFuture.supplyAsync(() -> {
            try {
                transactionTemplate.executeWithoutResult(status -> action.run());
                return new Attempt(true, null);
            } catch (Throwable error) {
                return new Attempt(false, error);
            }
        }, executor);
    }

    private static void await(CountDownLatch latch) {
        try {
            assertTrue(latch.await(5, TimeUnit.SECONDS));
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(exception);
        }
    }

    private static String errorText(Throwable error) {
        StringBuilder text = new StringBuilder();
        Throwable current = error;
        while (current != null) {
            if (current.getMessage() != null) {
                text.append(current.getMessage()).append('\n');
            }
            current = current.getCause();
        }
        return text.toString();
    }

    private enum Mutation {
        UNPAIR,
        REMOVE,
        SAVE,
        ABANDON
    }

    private record CrossOrderFixture(long firstOrderId, long secondOrderId, long invoiceId) {
    }

    private record SameOrderFixture(long orderId, long invoiceId, String employeeId, String costCenter,
            long entryId, long lineId) {
    }

    private record Attempt(boolean succeeded, Throwable error) {
    }
}
