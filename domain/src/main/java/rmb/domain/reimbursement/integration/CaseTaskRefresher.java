package rmb.domain.reimbursement.integration;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
import org.springframework.stereotype.Component;

import edu.fudan.langlab.domain.caseplan.CaseModelIdentity;
import edu.fudan.langlab.domain.caseplan.CaseStateMachineSubscriber;
import edu.fudan.mylang.pf.IModelObject;
import rmb.domain.caseplan.port.CaseTaskRefreshPort;

/**
 * 在跨聚合事实变化后，复用 Case 框架的自动求值实现刷新任务。
 */
@Component
public class CaseTaskRefresher implements CaseTaskRefreshPort {

    @Autowired
    private ApplicationContext applicationContext;

    @Override
    public void refresh(Object host) {
        IModelObject source = CaseModelIdentity.requirePersisted(host);
        String sourceType = CaseModelIdentity.typeName(source);
        Map<String, SubscriberAndHost> hosts = new LinkedHashMap<>();

        for (CaseStateMachineSubscriber subscriber
                : applicationContext.getBeansOfType(CaseStateMachineSubscriber.class).values()) {
            if (!sourceType.equals(subscriber.getStateOwnerTypeName())) {
                continue;
            }
            for (IModelObject resolvedHost : subscriber.resolveHosts(source)) {
                if (resolvedHost != null && resolvedHost.getId() != null) {
                    String key = subscriber.getCaseName() + ":" + resolvedHost.getId();
                    hosts.putIfAbsent(key, new SubscriberAndHost(subscriber, resolvedHost));
                }
            }
        }

        for (SubscriberAndHost pending : hosts.values()) {
            pending.subscriber().reconcile(pending.host());
        }
    }

    private record SubscriberAndHost(CaseStateMachineSubscriber subscriber, IModelObject host) {
    }
}
