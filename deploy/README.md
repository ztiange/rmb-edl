# 生产部署（deploy）

> 上位文档：[application-architecture §7](../design/application-architecture.md)（构建链与部署拓扑）。
> 本文是运行手册：拓扑、初始化、首启顺序与 DDL 维护。业务口径回到用例与裁决，本文不改写。

## 1. 拓扑

```
docker compose
├── mysql:8.0      数据卷持久化；DDL 由 ddl/01-schema.sql 初始化（含助手令牌表与生产唯一约束）
├── rmb-web        页面通道：REST + SPA，8081；负责首启引导与 EDL 升级链
└── rmb-agent      助手通道：/api/agent/**（含 GraphQL），8082；与 web 连同一库
```

两个通道是同一份运行镜像（`Dockerfile`，JRE 21 + fat jar），差异由 compose 的环境变量与命令参数注入。
生产配置在 `app/core/src/main/resources/application-prod.properties`：MySQL、`db.ddl=validate`、
助手令牌短命（默认 15 分钟、上限 1 小时）、admin 初始密码强制。

## 2. 构建

```bash
scripts/rmb-release.sh build      # domain 库 → 前端 → 双通道 fat jar → 镜像
```

产物落 `deploy/.build/`（已 gitignore）。分步：`jars` 只打包，`images` 只构建镜像。
`SKIP_DOMAIN=1` / `SKIP_UI=1` 可跳过已就绪的环节。

## 3. 首次部署

```bash
export MYSQL_ROOT_PASSWORD='<强密码>'
export MYSQL_PASSWORD='<强密码>'
export RMB_ADMIN_INITIAL_PASSWORD='<强密码>'   # admin 首登后立即修改并从环境移除
export COMPANY_NAME='<法人主体>' COMPANY_TAXPAYER_NO='<税号>'
docker compose -f deploy/docker-compose.yml up -d
```

mysql 容器首次启动自动执行 `ddl/01-schema.sql` 建表。compose 用 healthcheck 保证启动顺序：
**mysql 就绪 → web 完成首启引导与升级链 → agent**。

### 为什么 agent 必须等 web

EDL 升级链（`UpgradeApplicationListener`，上下文刷新时执行）幂等建立资源/动作目录与业务角色。
生产唯一约束（`resource.code`、`action(resource_id,code)` 等）加上后，**两个进程同时首启会并发插入
同一目录行，撞唯一约束导致后启动者失败**。web 先完成播种，agent 再启动时升级链已是幂等跳过。
开发运行脚本 `scripts/rmb-dev.sh` 同样先起 web 等就绪再起 agent。

### 首启引导

web 通道执行 `AdminBootstrap` / `AdminProvisioner`（开发与生产同一段）：创建 admin 并绑定三个管理角色
（权限管理员、组织管理员、流程职责管理员）。生产必须提供 `RMB_ADMIN_INITIAL_PASSWORD`，缺则拒绝启动。
admin 只做管理侧，不持业务权限点、不绑员工流程身份（REV-AC-10）。业务员工由管理员在页面建档。

## 4. DDL 维护

`ddl/01-schema.sql` 是表结构的唯一来源，生产 `db.ddl=validate` 只校验不建表。
脚本由 Hibernate 7.4.14 按 MySQL 方言对完整实体映射（平台工作流 + 领域 + 助手令牌）建表后导出，
再补两类内容：

1. **Hi/lo 序列表初始行**（60 张 `*_SEQ` 表的 `next_val`）：Hibernate 建表时插入，`mysqldump --no-data`
   会丢失；缺这些行时 validate 启动报 `Could not read a hi value`。
2. **生产唯一约束**（README「访问控制模型」要求）：账号 `accountId`、员工 `employeeId`、
   角色/资源 `code`、动作 `(resource_id,code)`、角色分配 `(account_id,role_id)`、
   授权 `(role_id,action_id)`、职责指定 `code`。模型层未声明，数据库侧补齐。

### 重新生成（实体变更后）

```bash
# 1. 起临时 MySQL（勿连生产库）
docker run -d --name rmb-ddl-tmp -e MYSQL_ROOT_PASSWORD=tmp -e MYSQL_DATABASE=rmb_ddl \
  -e MYSQL_USER=rmb -e MYSQL_PASSWORD=tmp -p 127.0.0.1:3308:3306 mysql:8.0 \
  --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci
# 2. web 通道以 db.ddl=create 连空库建表（完成升级链，序列表得到初始行）
RMB_ADMIN_INITIAL_PASSWORD='TmpInit2026x' java -Dhibernate.auto_quote_keyword=true \
  -jar app/web/server/target/rmb-web.jar --server.port=18091 --spring.profiles.active=prod \
  --db.url='jdbc:mysql://127.0.0.1:3308/rmb_ddl?useSSL=false&allowPublicKeyRetrieval=true' \
  --db.user=rmb --db.password=tmp --db.ddl=create
# 3. mysqldump --no-data 导出表结构；另查 60 张 *_SEQ 表的 next_val 补 INSERT
# 4. 用 SET FOREIGN_KEY_CHECKS=0/1 包裹（外键按字母序导出），追加唯一约束 ALTER
# 5. 干净库导入后以 db.ddl=validate 起双通道回归
```

导出与拼装的具体命令见 git 历史中本脚本的生成记录；核心是「建表库导出结构 + 序列表种子 + 唯一约束」。

## 5. 已验证（2026-12-13，本机 MySQL 8.0.46）

| 项 | 结果 |
|---|---|
| 干净库导入 DDL → prod + validate 起双通道 | 通过（127 表，admin 引导完成，升级链 V_0_13） |
| admin 首登改密 → 签发管理令牌 | 通过 |
| 建档员工自动开通账号并绑定流程身份 | 通过（E1001/E1002） |
| 角色分配、停用角色、职责指定 | 通过 |
| GraphQL 八问（Q01–Q08） | 全过（含停用角色标注、统计去重只计在职） |
| 负向：员工越权、myRoles.grants 越权、深度超限、撤权即时 401 | 全过 |
| 双进程同时首启 | 撞唯一约束（已用 compose 启动顺序规避，见 §3） |

## 6. 助手插件（DSH）

插件包 `agentic-plugin/dsh-rmb-edl-0.1.0.tgz` 由部署方装入 DSH 实例，配置 `RMB_AGENT_BASE` /
`RMB_AGENT_TOKEN` / `RMB_AGENT_ACCOUNT` / `RMB_DSH_ACTOR`（见 [agentic-plugin/README.md](../agentic-plugin/README.md)）。
**当前宿主演示身份硬编码 E1001，只可单人隔离演示，不可作为共享多用户服务**；共享部署须由可信宿主
提供真实操作者身份映射，这部分不在本轮发布范围。
