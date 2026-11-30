package rmb.domain.reimbursement.port;

// 票据绑定查询端口：票据是否被生效报销单绑定，权威派生自报销明细行（跨聚合查询）。
// 实体经此端口反查，避免实体直接依赖生成的明细 DAO 造成循环；实现见 reimbursement.integration。
// 消费侧不再经此端口：消费自登记起归属唯一一张报销单（REV-EXP-51），可写性由单据状态判定。
public interface ClaimOccupationPort {

    Boolean isInvoiceOccupied(Long invoiceId);

    Boolean isInvoiceOccupiedByOther(Long invoiceId, Long excludeOrderId);
}