# OPS-DEVDB-01 · 开发库按新凭证关系重建

- 记录日期、确认日期：2026-11-30。
- 确认依据：用户针对 REV-EXP-52 的存量关系处理明确指示“清理数据重建 devdb”。
- 作用范围：仅限仓库内默认开发 HSQLDB 文件库 `app/data/devdb`；不代表生产或其他环境的存量数据可以直接删除。

## 问题背景

旧开发库仍以 `LINEINVOICE` 保存报销明细直接绑定凭证的关系，不符合 REV-EXP-52 的单级选入与行级配对结构。该库只含开发种子和联调数据，不具备需要保留的财务业务事实。

## 结论

1. 不迁移旧 `LINEINVOICE` 数据；删除实时 `devdb.script`、`devdb.properties` 及其他正在使用的同名 HSQLDB 运行文件。
2. 使用当时已构建的应用和当前 EDL 模型，以 `db.ddl=create` 和 `app.dev.seed=true` 重建开发库。
3. 重建后必须包含 `selectedEvidences` 与 `pairedEvidences` 的持久化集合表，不得包含 `LINEINVOICE`；报销单、报销明细、凭证和消费业务表应保持无业务数据，仅允许开发种子。
4. 使用 `db.ddl=validate` 再次启动，确认新结构可由应用校验且开发种子可正常读取。
5. 既有 `devdb` 历史备份文件不属于本次实时库，不删除；如需清除这些本地备份须另行明确授权。
6. 生产环境仍使用 `db.ddl=validate`，升级时必须单独制定并验证无损迁移；本记录不授权删除生产数据。

## 影响范围

替代 [REV-EXP-52](2026-11-30-reimbursement-evidence-selection.md#未确认事项) 未确认事项 2 在开发库范围内的“迁移或清理”选择。其他环境的存量关系处理仍待裁决。
