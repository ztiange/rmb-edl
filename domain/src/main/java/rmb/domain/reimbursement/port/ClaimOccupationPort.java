package rmb.domain.reimbursement.port;

// 征召占用查询端口：消费/票据是否被生效报销单占用，权威派生自报销明细行（跨聚合查询）。
// 实体经此端口反查，避免实体直接依赖生成的明细 DAO 造成循环；实现见 reimbursement.integration。
public interface ClaimOccupationPort {

    Boolean isEntryOccupied(Long entryId);

    Boolean isEntryOccupiedByOther(Long entryId, Long excludeOrderId);

    Boolean isInvoiceOccupied(Long invoiceId);

    Boolean isInvoiceOccupiedByOther(Long invoiceId, Long excludeOrderId);
}