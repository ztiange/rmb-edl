package rmb.domain.caseplan.port;

/**
 * 对指定领域对象重新求值其全部 Case Task。
 *
 * Case 框架默认只在实体状态机迁移时自动求值。跨聚合操作会改变 Case 守卫条件，
 * 但不一定改变 Case 宿主的状态，因此需要一个显式的技术入口触发同一套 reconcile。
 */
public interface CaseTaskRefreshPort {

    void refresh(Object host);
}
