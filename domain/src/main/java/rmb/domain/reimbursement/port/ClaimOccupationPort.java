package rmb.domain.reimbursement.port;

// 消费凭证资格与单级占用端口：占用权威派生自未作废报销单的已选集合。
// 实体经此端口回查凭证来源与其它单据关系，避免报销核心直接依赖消费凭证实体。
// 消费侧不再经此端口：消费自登记起归属唯一一张报销单（REV-EXP-51），可写性由单据状态判定。
public interface ClaimOccupationPort {

    Boolean isEvidenceAdmittedAndOwned(Long evidenceId, String source, Long ownerId, String ownerSource);

    Boolean matchesCompanyBuyer(Long evidenceId, String source, String companyName, String companyTaxpayerNo);

    Boolean isEvidenceOccupied(Long evidenceId, String source);

    Boolean isEvidenceOccupiedByOther(Long evidenceId, String source, Long excludeOrderId);
}
