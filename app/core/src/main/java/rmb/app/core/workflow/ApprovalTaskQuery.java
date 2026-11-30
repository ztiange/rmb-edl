package rmb.app.core.workflow;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import edu.fudan.langlab.domain.security.User;
import edu.fudan.langlab.domain.task.ProcessTaskExtension;
import edu.fudan.langlab.domain.task.TSKTask;
import edu.fudan.langlab.domain.task.TSKTaskCriteria;
import edu.fudan.langlab.domain.task.TSKTaskExtension;
import edu.fudan.langlab.domain.task.TSKTaskOwner;
import edu.fudan.langlab.domain.task.TSKTaskStatus;
import edu.fudan.langlab.domain.workflow.BaseUser;
import edu.fudan.langlab.domain.workflow.BusinessProcess;
import edu.fudan.mylang.pf.IObjectFactory;
import rmb.app.auth.SessionSystemUserService;

// 任务驱动待办归属（UC-11-05 V1、WF-R6）：待办归属在流程启动 registTask 时按当时责任人快照落 TSKTask，
// 之后改派职责只影响新流程，不移动在办任务。应用层一律读任务表的归属，不再按「当前职责」实时过滤。
// 职责指定回答「谁来做」，办理仍由各端点的业务权限门禁约束（REV-ORG-08：指定不赋权）。
@Component
public class ApprovalTaskQuery {

    @Autowired
    private IObjectFactory objectFactory;

    @Autowired
    private SessionSystemUserService systemUserService;

    // 当前会话用户的任务归属（只查不建）：未绑定流程身份或尚无归属行时为空，待办自然为空
    @Transactional(readOnly = true)
    public TSKTaskOwner currentOwner() {
        User user = systemUserService.getCurrentUser();
        if (!(user instanceof BaseUser baseUser)) {
            return null;
        }
        return baseUser.asTaskOwner();
    }

    // 本人名下仍在办的全部流程任务（跨流程类型）；按生成时间升序，类型由各调用方按实例判定
    @Transactional(readOnly = true)
    public List<TSKTask> myProcessingTasks() {
        TSKTaskOwner owner = currentOwner();
        if (owner == null) {
            return List.of();
        }
        TSKTaskCriteria criteria = objectFactory.createQueryCriteria(TSKTaskCriteria.class);
        criteria.setOwner(owner);
        criteria.setStatus(TSKTaskStatus.processing);
        criteria.addASC("genDate");
        return new ArrayList<>(criteria.list());
    }

    // 任务直连的流程实例：经 ProcessTaskExtension.businessProcess（完结后 token 解绑，仍保留实例作历史）
    public static BusinessProcess processOf(TSKTask task) {
        TSKTaskExtension extension = task.getExtension();
        return extension instanceof ProcessTaskExtension processExtension
                ? processExtension.getBusinessProcess() : null;
    }

    // 本人是否持有该流程实例的在办任务：办理与详情归属校验的唯一依据（替代当前职责比对）
    @Transactional(readOnly = true)
    public boolean owns(BusinessProcess process) {
        if (process == null) {
            return false;
        }
        for (TSKTask task : myProcessingTasks()) {
            BusinessProcess bound = processOf(task);
            if (bound != null && Objects.equals(bound.getId(), process.getId())) {
                return true;
            }
        }
        return false;
    }
}