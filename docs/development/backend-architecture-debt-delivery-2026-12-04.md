# 后端架构债修复交付

## 领域读取

Context Builder 只直接读写 `ContextSnapshot`。项目与分类、规划、章节、场景、显式选中的草稿和已确认设定通过各自的领域服务读取。`ChaptersService` 通过 Scenes 获取装配正文和已确认摘要，通过 Projects、Planning 查询项目和分卷。正文装配的读取、版本写入和激活共用事务客户端。架构回归检查文件和业务目录依赖环，并限制 Context Builder 与 Chapters 直接访问的 Prisma 模型。

## 项目档案追溯

新书构思、已有小说修改和主线重构均由 Generation 编排。模型调用之前保存任务、上下文、Prompt 版本与实际消息、Provider 参数和运行中尝试。模型在事务外执行，成功时尝试、任务终态和候选一起提交。解析失败保留已经收到的原文。卷宗应用沿用待审、字段范围和过期保护。

新书任务和候选保存为全局记录。作者确认时，Projects 使用审阅后的字段建书，AiDrafts 在同一事务登记正式项目 ID。重复确认复用该项目。全局任务和项目任务的普通 trace 分别校验作用域，正式项目可通过独立接口反查新书来源。旧草稿继续兼容，早期模型调用没有可回填的运行记录。

## 定向验证

- API 21 项、Web 49 项定向测试通过。前后端类型检查与 API 构建通过。
- 真实 PostgreSQL 通过 13 组生成追溯和 19 组后端加固检查。覆盖候选并发提交、范围隔离、生成中软删除、原文保留、章节装配回滚和单连接池。
- 编译后的 Nest 应用使用单连接池和 Mock Adapter，HTTP 走通全局候选、确认重试、建书来源反查、卷宗应用及失败追溯。
- 本机开发库应用 `20261204110000_trace_project_profile_generation`。验证数据使用临时 schema，未修改既有小说数据。

测试使用模拟模型。全量回归、全面对抗审查和进程退出后的后台任务恢复不在本轮验证范围。

[追溯 API](../modules/generation-traceability-api.md) · [迁移说明](../database/migrations/0015-trace-project-profile-generation.md)
