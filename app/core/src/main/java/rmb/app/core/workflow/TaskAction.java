package rmb.app.core.workflow;

import java.util.List;

// 动作由任务类型声明，界面据此渲染、不自行推断（任务驱动审批工作台）。
// 第一期两类审批流程（备用金申请审批、报销审批）的动作集相同：批准 / 驳回，均须填写意见。
// 动作 availability 由后端声明，办理仍受各端点业务权限门禁约束（职责≠授权）。
public record TaskAction(String action, String label, boolean commentRequired) {

    public static final List<TaskAction> APPROVAL = List.of(
            new TaskAction("approve", "批准", true),
            new TaskAction("reject", "驳回", true));
}