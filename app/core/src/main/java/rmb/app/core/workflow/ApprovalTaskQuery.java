package rmb.app.core.workflow;

import java.util.Comparator;
import java.util.stream.StreamSupport;
import java.util.List;
import java.util.Objects;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import edu.fudan.langlab.domain.task.ProcessTaskExtension;
import edu.fudan.langlab.domain.task.TSKTask;
import edu.fudan.langlab.domain.task.TSKTaskExtension;
import edu.fudan.langlab.domain.workflow.BusinessProcess;
import edu.fudan.langlab.domain.workflow.ProcessTaskExtensionService;

// 任务驱动待办归属（UC-11-05 V1、WF-R6）：待办归属在流程启动 registTask 时按当时责任人快照落 TSKTask，
// 之后改派职责只影响新流程，不移动在办任务。应用层一律读任务表的归属，不再按「当前职责」实时过滤。
// 职责指定回答「谁来做」，办理仍由各端点的业务权限门禁约束（REV-ORG-08：指定不赋权）。
@Component
public class ApprovalTaskQuery {

    @Autowired
    private ProcessTaskExtensionService tasks;

    // 按分派身份查询本人所有在办任务，审批和员工侧工作台共用。
    @Transactional(readOnly = true)
    public List<TSKTask> myProcessingTasks() {
        return StreamSupport.stream(tasks.getMyProcessingTasks().spliterator(), false)
                .sorted(Comparator.comparing(TSKTask::getGenDate))
                .toList();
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