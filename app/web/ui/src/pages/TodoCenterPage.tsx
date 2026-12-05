import { PageContainer } from '@ant-design/pro-components';
import { Alert, Button, Empty, Space, Table, Tabs, Typography } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { tasksApi, type TaskItem } from '../api/tasks';
import { TaskWorkbench, taskSourceTone, taskTypeLabel } from '../components/TaskDetailDrawer';
import { Chip } from '../components/Chip';
import { useAuth } from '../auth/AuthContext';
import { PERM } from '../auth/permissions';
import { errorText, formatElapsed } from '../utils/format';

function isLongWait(since: string | null): boolean {
  return since ? Date.now() - new Date(since).getTime() >= 24 * 3600 * 1000 : false;
}

// 统一待办：只回答「现在有哪些任务要办」。一行一个任务，只呈现任务壳事实；
// 这件事是什么、能办什么都在右侧详情里按 taskId 取（见 TaskWorkbench）。
// 清单不按业务类型分流、不合并同一业务对象上的不同任务，匹配组之类的非任务对象不会出现在这里。
export default function TodoCenterPage() {
  const [filter, setFilter] = useState<string>('all');
  const [taskId, setTaskId] = useState<number | null>(null);
  const { can } = useAuth();
  const navigate = useNavigate();

  const tasksQuery = useQuery({
    queryKey: ['tasks'],
    queryFn: () => tasksApi.list(),
  });

  const items = tasksQuery.data?.items ?? [];
  const types = useMemo(() => [...new Set(items.map((item) => item.taskType))], [items]);
  const visible = filter === 'all' ? items : items.filter((item) => item.taskType === filter);
  const countOf = (type: string) => items.filter((item) => item.taskType === type).length;

  // 清单变化后保持右侧详情有效：当前任务被筛掉或已办理结束时改选第一条可见任务
  useEffect(() => {
    if (visible.length === 0) {
      if (taskId !== null) {
        setTaskId(null);
      }
      return;
    }
    if (taskId === null || !visible.some((item) => item.taskId === taskId)) {
      setTaskId(visible[0].taskId);
    }
  }, [visible, taskId]);

  const openTask = (id: number) => {
    setTaskId(id);
    // 窄屏为上下布局：选中后把详情面板滚入视野，避免需要手动下滑
    if (window.innerWidth <= 1180) {
      window.setTimeout(() => {
        document.querySelector('.detail-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 0);
    }
  };

  // 空态不能只说「没有任务」：按本人权限给出能发起的事项入口，否则新用户不知道下一步去哪
  const nextSteps = [
    can(PERM.applyAdvance) && { label: '新建备用金申请', path: '/authorder/advance-applications' },
    can(PERM.fileDirect) && { label: '去直报填报', path: '/reimbursement/direct-filings' },
  ].filter((step): step is { label: string; path: string } => Boolean(step));

  const selected = visible.find((item) => item.taskId === taskId) ?? null;

  return (
    <PageContainer
      header={{
        title: '待办',
        subTitle: '需要我处理的任务。一行一个任务，按等待时长排序，等待最久的最先处理；这件事是什么、能办什么，在右侧详情里读。',
        extra: [
          <Button key="refresh" loading={tasksQuery.isFetching} onClick={() => void tasksQuery.refetch()}>
            刷新
          </Button>,
        ],
      }}
    >
      {tasksQuery.isError && (
        <Alert
          type="error"
          showIcon
          message={`任务清单加载失败：${errorText(tasksQuery.error)}`}
          action={
            <Button size="small" onClick={() => void tasksQuery.refetch()}>
              重试
            </Button>
          }
          style={{ marginBottom: 16 }}
        />
      )}

      {tasksQuery.isError ? null : items.length === 0 && !tasksQuery.isLoading ? (
        <div className="sheet" style={{ padding: '44px 16px', textAlign: 'center' }}>
          <Empty description="当前没有需要我处理的任务">
            {nextSteps.length > 0 && (
              <Space>
                {nextSteps.map((step) => (
                  <Button key={step.path} onClick={() => navigate(step.path)}>
                    {step.label}
                  </Button>
                ))}
              </Space>
            )}
          </Empty>
        </div>
      ) : (
        <>
          <Tabs
            className="filter-tabs"
            activeKey={filter}
            onChange={setFilter}
            items={[
              { key: 'all', label: <span>全部<span className="count">{items.length}</span></span> },
              ...types.map((type) => ({
                key: type,
                label: (
                  <span>
                    {taskTypeLabel(type)}
                    <span className="count">{countOf(type)}</span>
                  </span>
                ),
              })),
            ]}
          />

          <div className="workbench">
            <div className="sheet is-tight" style={{ overflow: 'hidden' }}>
              <Table<TaskItem>
                className="ledger"
                rowKey="taskId"
                loading={tasksQuery.isLoading}
                dataSource={visible}
                pagination={false}
                locale={{ emptyText: <Empty description="当前筛选下没有任务" /> }}
                rowClassName={(record) =>
                  `task-row${record.taskId === taskId ? ' is-selected' : ''}`
                }
                onRow={(record) => ({
                  onClick: () => openTask(record.taskId),
                })}
                columns={[
                  {
                    title: '已等待',
                    dataIndex: 'since',
                    width: 84,
                    render: (value: string | null) => (
                      <span className={`wait${isLongWait(value) ? ' is-long' : ''}`}>
                        {formatElapsed(value)}
                      </span>
                    ),
                  },
                  {
                    title: '任务',
                    key: 'task',
                    render: (_value, record) => (
                      <div>
                        <div className="cell-title">{record.taskName}</div>
                        {record.description && <div className="cell-sub">{record.description}</div>}
                      </div>
                    ),
                  },
                  {
                    title: '类型',
                    dataIndex: 'taskType',
                    width: 150,
                    render: (value: string, record) => (
                      <Chip tone={taskSourceTone(record.sourceKind)}>{taskTypeLabel(value)}</Chip>
                    ),
                  },
                  {
                    title: '来源',
                    dataIndex: 'sourceKind',
                    width: 84,
                    render: (value: string) => (
                      <Typography.Text type="secondary">
                        {value === 'process' ? '流程任务' : '业务任务'}
                      </Typography.Text>
                    ),
                  },
                ]}
              />
              <div className="sheet-foot">
                <span>共 {visible.length} 条</span>
                <span>按等待时长排序，等待最久的最先处理</span>
              </div>
            </div>

            <aside className={`detail-panel${selected ? '' : ' is-empty'}`}>
              {selected && (
                <TaskWorkbench key={selected.taskId} taskId={selected.taskId} onDone={() => setTaskId(null)} />
              )}
            </aside>
          </div>
        </>
      )}
    </PageContainer>
  );
}
