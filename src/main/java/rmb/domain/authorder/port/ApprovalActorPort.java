package rmb.domain.authorder.port;

import edu.fudan.langlab.domain.organization.Party;

// 审批参与者解析端口：把审批角色或指定用户解析为流程引擎可识别的参与者。
// 角色来源、用户启用状态、代理与组织路由均由实现决定；流程只依赖本契约。
public interface ApprovalActorPort {

    // 一个审批节点返回一个责任人；无法解析时抛异常，不返回 null。
    Party actorForRole(String roleCode, ApprovalActorContext context);

    Party actorForUser(String userId);
}
