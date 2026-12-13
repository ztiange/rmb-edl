# TECH-20261213-01 · 助手泛化查询读侧采用 GraphQL（有条件）

- 裁决日期：2026-12-13；记录日期：2026-12-13。
- 确认依据：用户在方案讨论中要求按 GraphQL 方向「做一个计划」，并于同日确认把计划落到 `design/agent-driven/`。
- 背景：逐问加工具的闭集查询无法覆盖组合式提问（「张三有哪些角色」「哪些在职员工没有角色」等）。前版计划 D2（[plan.md](../../../design/agent-driven/plan.md)、[plan-v2.md](../../../design/agent-driven/plan-v2.md)）否决开放 GraphQL，理由是行作用域、字段与存在性泄漏、错误契约与双套模型。

## 确认结论

1. 助手读侧引入**只读 GraphQL 查询层**作为泛化查询协议，替代「每个问题一个工具／端点」的扩展方式；已登记的七个查询工具与 View 保留过渡，收敛另行评审。
2. 前版 D2 的否决理由逐项以工程约束回应：类型、字段、关系按可见性白名单生成 Schema；行作用域与关系授权由服务端注入并逐关系鉴权；深度 ≤ 2、至多一个 to-many、分页上限与复杂度限制沿用 D8；GraphQL `errors` 一律按失败处理，不得解释为空结果；401/403 保持 HTTP 语义。
3. **有条件采用**：以技术验证（spike）确认 Spring GraphQL 与 Boot 4.0.9、langlab BOM 及自定义 ORM 共存，且门禁与错误契约可落地；验证失败则回退受控 JSON 查询协议，业务语义与可见性设计不变，回退须另立记录。
4. 首批范围限员工、授权角色、授权项、流程职责四概念的 Query；不引入 Mutation，业务写入仍走确定性界面（[TECH-20261211-01](2026-12-11-agent-ui-write-boundary.md)）。
5. Schema 来源以 EDL 元模型为目标；`edl-model.json` 导出完整性未验证前允许手写 SDL，两者以可见性矩阵为唯一授权输入。

## 影响范围

- 计划：[泛化查询实施计划](../../../design/agent-driven/generalized-query-plan.md)；`plan.md` D2 行加取代备注，原文不改写。
- spec：可见性矩阵与查询用例（草案）承接 [REV-QUERY-01](2026-12-13-agent-query-authorization.md)、[REV-QUERY-02](2026-12-13-role-assignment-disclosure.md)。
- 实现：`app/core` 关系查询服务、`app/agent/server` GraphQL 端点与字段级授权、`agentic-plugin` 的 describe/query 工具。

## 取代关系

- 部分取代 [plan.md](../../../design/agent-driven/plan.md) D2 与 [plan-v2.md](../../../design/agent-driven/plan-v2.md) D7「读侧不用 GraphQL」的结论；其余决策（D5 分层、D8 关系约束、D9/D10 派生权威、会话只读）继续适用。plan-v2 为存档草案，不回写。
