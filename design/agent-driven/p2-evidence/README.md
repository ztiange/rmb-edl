# P2 验证证据（真实通道 + 真实模型）

这一轮的**原始素材**，slide（`../workspace-p2-verification.pptx`）里的每张页面图都取自这里。

```
p2-evidence/
  00-deck-contact-sheet.png   13 页缩略总览
  01-screenshots-wall.png     9 张页面截图的带标签拼版（一屏看全）
  screenshots/                无头 Chrome 真实运行截下来的页面（2 倍像素，2880×1800）
  slides/                     slide 逐页渲染（110 dpi，方便不开 PowerPoint 直接看）
```

## 这些图是跑出来的，不是画的

- 运行环境：真实 PostgreSQL（5740）+ 真实助手通道（8341）+ 真实页面通道（8340，签发令牌）
  + 独立 DSH 实例（5801，`DSH_HOME=/tmp/rmb-ws-verify`）+ 无头 Chrome（9333，CDP）。
- 业务事实：以 E1001 真实提交两笔备用金申请，E1002（审批人）名下产生两条真实审批任务。
- 模型：DSH 已配置的 DeepSeek key（隔离 home 用软链指向 `~/.dsh/.credentials.yaml`，不复制密钥）。
- 断言脚本：`app/agent/dsh/test/browser/verify-workbench.mjs --mode real`，19 项全过、零异常。

## 截图对照

| 文件 | 这一步证明了什么 |
|---|---|
| `00-overview.png` | 待办清单来自真实接口；未选任务时不预建会话 |
| `01-task-101.png` | 选中任务后：中央是真实审批事实（张三 / 3500.00 / PENDING），右侧是它的会话 |
| `02-task-102.png` | 换到第二条任务，会话列整体换掉 |
| `05-history.png` | 历史只列本任务的会话（默认 + 新建） |
| `06-new-session.png` | 新会话追加，默认会话不变 |
| `09-conversation.png` | 在面板里发问，6 秒后收到真实模型的回答（工具读回真实事实） |
| `10-after-restart.png` | 重启 DSH 进程后重开页面，绑定仍是同一个 `sessionId` |
| `07-narrow-900.png` | 900px 窄屏左栏收成 rail |

## 已知缺口（写进 slide 与计划 §9）

P4 未做：模型能通过 `rmb_work` 读到任务，但**不知道面板当前选中哪条**——它反问「taskId 2 还是 4」。
`agent.session.id → 绑定 → prompt section` 的任务上下文注入还没实现。
