# 后端对抗审查修复记录

用户在 2026-12-03 确认修复本轮全部 14 项问题。改动保留单 owner 本地工作台定位，不引入远程登录、多用户权限或新生成流程。

## 修复与验收

| 编号 | 修复 | 验证 |
| --- | --- | --- |
| P0-01 | Project、实体及子资源写入按字段 schema 校验；拒绝 Prisma 操作对象、嵌套关系和未开放字段。已有白名单接口继续忽略未知字段，不把它们传入 Prisma。 | 嵌套章节物理删除被拒绝，正文保留；人物 projectId/canonStatus 注入被拒绝。 |
| P1-01 | API、PostgreSQL、Redis 绑定 loopback；API 先检查 Host 和 Origin，CORS 只允许已配置的本地 Web 来源。 | 实际监听地址和 Compose 端口均为 127.0.0.1；不可信 Origin/Host 返回 403；Vite 代理返回正常 health。 |
| P1-02 | ChapterVersion / SceneVersion PATCH 创建新的修订记录；原内容保留；Scene 修订 basedOnVersionId 指向原版本。 | 原版本正文不变；返回新 ID；编辑当前版本时 current 指针转向新修订。 |
| P1-03 | 草稿编辑、丢弃、应用、重生成进入事务后锁定草稿行并检查 pending；应用写入通过使用同一事务连接的领域服务完成。删除原有绕过领域服务的备用写入路径。 | PostgreSQL 多连接并发应用只成功一次；apply/discard 只成功一个迁移；最后状态写入失败时正文创建和激活一起回滚。 |
| P1-04 | 修改章节摘要、场景摘要或交接后回到 draft。 | 三类 confirmed 内容编辑后均需重新确认。 |
| P1-05 | 直接资源访问检查有效 Project；场景及场景子资源同时检查有效 Chapter / Scene。 | 删除父级后，通过旧 ID 读写子资源均失败。 |
| P1-06 | Context Builder 保留真实领域字段，包括人物性格、动机、背景、状态，以及地点、势力、物种、规则、道具、能力的专有字段。 | 真实 Character 字段进入场景 related/assets。 |
| P1-07 | 超时 signal 持续至响应体消费完毕，并与外部取消 signal 组合；流中异常输出结构化 error；结束时清理 reader。禁止自动跟随重定向。 | 提前返回 headers 的 JSON 和 SSE 均在超时后结束；外部 signal 不会关闭内部超时。 |
| P2-01 | 激活与删除共用 Scene 行锁；删除当前 ScenePlan / SceneVersion 与清理 current 指针在同一事务中完成。 | 删除后指针为 null；激活/删除竞争不会复活无效指针。 |
| P2-02 | ChapterPlan 转章节在事务中锁定计划行，重新检查关联状态并写入。 | PostgreSQL 多连接只创建一个章节。 |
| P2-03 | Provider 的 projectId 降序显式使用 nulls last。 | 实际 PostgreSQL 选择项目 Provider，而非全局 Provider。 |
| P2-04 | userInput / userGuidance 进入所有已实现 purpose 的 payload 和快照。 | 场景预览、章节快照保留指令。 |
| P2-05 | 地点、势力、物种、道具父级检查遍历祖先，拒绝环与无效祖先；父级更新使用同项目同类型的事务 advisory lock。 | A→B→A 被拒绝；两个并发父级更新只有一个成功。 |
| P2-06 | 写入类型在字符串、数组和 Prisma 调用之前校验，拒绝不合法整数、boolean、JSON 和操作对象；字段 schema 区分实际可空性。 | baseUrl:42、genreIds:"bad" 返回 BadRequest；实际 HTTP 为 400；项目章节数和字数允许 null 清空。 |

## API 行为变化

- Project 和实体接口的未知字段返回 400，不支持 Prisma 嵌套 write。章节、场景和草稿中已有的字段白名单保留兼容行为：未知字段被忽略，只有已开放字段能写入。
- `PATCH /projects/:projectId/chapter-versions/:versionId` 与 `PATCH /projects/:projectId/scene-versions/:versionId` 返回新的版本 ID。编辑当前版本时自动把 current 指针转向新版本；编辑历史版本时新记录是候选，不改变 current。客户端应使用返回记录，后续查询会列出旧、新版本。
- 摘要和交接 PATCH 返回 draft。正式确认仍走各自 confirm 接口。
- 草稿终态不能再次编辑、应用、丢弃或重生成；并发竞争失败返回清晰的 pending 状态错误。应用失败不会留下部分正式数据。
- 删除当前场景计划或正文版本后 current 指针为空，用户可以重新选择其他已有版本。
- API 默认仅用于本机。默认允许 `http://localhost:5173`、`http://127.0.0.1:5173` 和 IPv6 loopback Web 来源；端口跟随 `WEB_PORT`，额外来源由 `WEB_ORIGINS` 逗号分隔配置。配置来源不开放远程监听，也不提供远程认证。

## 验证

执行并通过：

- 全部后端 spec：32/32 runner 项通过（包括既有按文件运行的行为测试）。
- `scripts/backend-hardening-integration.ts`：15 个集成检查组通过，覆盖真实 Prisma 校验、事务回滚、多连接竞争、Provider 排序、上下文和删除边界。
- API typecheck 和 build；Web typecheck。
- 全部 Web 测试：266/266。
- Compose 配置校验、服务重建后的健康状态、实际端口地址。
- API health、Vite proxy health、错误输入 400、外部 Origin/Host 403。

只读代码复核发现激活/删除竞争、并发层级成环、可空整数清空兼容性三处遗漏；已补齐并重跑后端、类型、构建及真实 PostgreSQL 并发检查，复核未发现本轮范围内其他严重问题。

集成脚本仅允许本地数据库，创建独立临时 schema、应用现有迁移，结束后 DROP 该 schema。没有变更业务 schema，没有新 migration，没有调用付费模型，也没有修改既有小说记录。测试不会自动修复过去已经产生的错误数据；旧正文若此前被原地覆盖，需要从备份恢复。
