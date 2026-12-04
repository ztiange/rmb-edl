package rmb.app.core.authorder;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import rmb.app.common.ApiRejection;
import rmb.domain.authorder.AdvanceApplication;
import rmb.domain.authorder.integration.AdvanceSettlementService;
import rmb.domain.fundexecution.FundArrangement;
import rmb.domain.fundexecution.FundArrangementDAO;
import rmb.domain.reimbursement.integration.ReimbursementService;

/**
 * 备用金结清发起的共享编排（UC-01-03 步骤 1–3）：页面通道与助手通道共用。
 *
 * 退款金额由领域按实际往来余额生成，调用方不传金额，也不能改金额；两个入口只负责
 * 「谁在什么权限下发起」，顺序与副作用只写在这里：
 * 先挡重复发起 → 自动作废空白活动草稿（REV-EXP-55）→ 领域形成退款安排并为借款人建立退款待办
 * （REV-EXP-56）。抽到 core 是为了避免页面与助手各自排一遍顺序后给出不同结果。
 */
@Component
public class AdvanceSettlementCommands {

    private static final String SOURCE = AdvanceApplication.class.getName();

    @Autowired
    private AdvanceSettlementService settlementService;

    @Autowired
    private ReimbursementService reimbursementService;

    @Autowired
    private FundArrangementDAO arrangementDAO;

    public FundArrangement initiateRefund(AdvanceApplication application) {
        if (application == null) {
            throw ApiRejection.notFound("APPLICATION_NOT_FOUND", "备用金申请不存在");
        }
        FundArrangement existing = arrangementDAO.findRefundBySource(application.getId(), SOURCE);
        if (existing != null) {
            throw ApiRejection.badRequest("REFUND_ARRANGEMENT_EXISTS",
                    "该申请已有退款安排，请完成声明与匹配后再发起");
        }
        reimbursementService.abandonEmptyDraftOf(application);
        return settlementService.initiateRefund(application);
    }
}
