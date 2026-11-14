package rmb.domain.evidence.port;

// 征召占用端口：票据是否已被报销单权威征召（提交生效后的占用）。
// 占用事实归报销明细行派生；票据与报销同上下文，经此端口反查以打断 entity↔DAO 生成类型循环，不变量仍归票据实体。
// 征召后不可作废（UC-16-02 V1），须先由报销单驳回/作废释放征召。
public interface InvoiceClaimPort {

    // true＝已被某张生效报销单征召（同上下文票据来源唯一，按 id 反查即可）。
    Boolean isClaimed(Long invoiceId);
}