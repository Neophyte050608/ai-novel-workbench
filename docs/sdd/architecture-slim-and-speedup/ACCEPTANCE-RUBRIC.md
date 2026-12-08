# SDD 总验收标准与门禁手册（Acceptance Rubric）

> 本文档供最终验收阶段使用。所有任务（T01–T10）合入后，必须逐项通过以下**功能零回归、性能实测、代码精简量、架构合规**四类硬门禁，方可签收。

---

## 1. 全量自动化门禁（一票否决）

以下 5 条命令必须全部退出码为 `0` 且无跳过核心用例：

```sh
pnpm typecheck
pnpm lint
pnpm build
pnpm test:web
(cd apps/api && pnpm exec tsx --test "src/**/*.spec.ts")
```

补充定向回归检查：
- `pnpm --filter @ai-novel/web exec tsx --test test/noManualRefresh.test.ts` 通过；
- `apps/web/scripts/check-architecture.mjs` 退出码为 `0`；
- `pnpm db:generate` 与迁移检查（若本地 DB 在线，执行 `pnpm db:deploy`）无报错。

---

## 2. 性能量化验收表

| 指标 | 基线（2026-12-08） | 验收阈值 | 验证方法 |
| --- | --- | --- | --- |
| 章节工作台加载进度请求数（N 章 × S 场景） | `2N + S` 次 HTTP（50×3 = 250+ 次） | **`1` 次 HTTP**（`O(1)`，与 N/S 无关） | 单测 mock API 调用计数 + 浏览器 Network 实测 |
| `buildGenerateChapter` / `buildSummarizeChapter`（10 场景）DB 查询数 | ~48 次（含 40 次串行场景查库） | **≤ 12 次**（0 个循环内 `await` 查库） | `context-builder.service.spec.ts` 记录 Prisma mock 调用次数 |
| AI 预览后直接点击生成的重复上下文构建 | 2 次完整构建 | **1 次**（复用预览快照或缓存命中） | `scene-writing-generation.service.spec.ts` 断言 `preview` 调用次数 |
| SSE 持续 10 秒推送期间 PostgreSQL 读/写次数 | ~50 次读 + ~66 次 `FOR UPDATE` 事务写 | **≤ 4 次写（建任务/开始/保存/终态），0 次轮询读** | `generation-progress.service.spec.ts` 计数器断言 |
| 单场景切换并发请求数 | 5 次独立请求 | **≤ 2 次**（复用 profile 与 React Query 缓存） | Web 单测断言 API 调用次数 |
| Web 生产首屏静态大图与死图 | 2.23 MB + 667 KB 同步打入首屏 + 1.76 MB 死图 | **0 死图**，主入口 JS/CSS 不静态绑定 >300 KB PNG | 检查 `apps/web/dist/assets/` 文件清单与 Vite manifest |
| `ChapterWorkspace` 正文输入重渲范围 | 每键重渲整个 Navigator + 侧栏 + 8 Dialog | 仅正文编辑器子树重渲 | React Profiler / 单测 render counter 断言 |

---

## 3. 代码量精简验收表

使用统一统计脚本（排除 `node_modules`、`dist`、`public`）核验前后行数：

```sh
node -e '
const fs = require("fs"), path = require("path");
const skip = new Set(["node_modules",".git","dist","build","coverage","public"]);
let prodWebTs=0, webCss=0, prodApi=0, shared=0, tests=0;
function walk(d){
  for(const e of fs.readdirSync(d,{withFileTypes:true})){
    if(skip.has(e.name)) continue;
    const f = path.join(d,e.name);
    if(e.isDirectory()){walk(f);continue;}
    const ext = path.extname(e.name);
    if(![".ts",".tsx",".js",".mjs",".css",".prisma"].includes(ext)) continue;
    const rel = f.split(path.sep).join("/");
    const n = fs.readFileSync(f,"utf8").split(/\r?\n/).length;
    if(rel.includes("/test/")||rel.includes(".test.")||rel.includes(".spec.")) tests+=n;
    else if(rel.startsWith("apps/web/")&&ext===".css") webCss+=n;
    else if(rel.startsWith("apps/web/")) prodWebTs+=n;
    else if(rel.startsWith("apps/api/")) prodApi+=n;
    else if(rel.startsWith("packages/")) shared+=n;
  }
}
walk("apps"); walk("packages");
const prodTotal = prodWebTs + webCss + prodApi + shared;
console.log({ prodWebTs, webCss, prodApi, shared, prodTotal, tests, grandTotal: prodTotal + tests });
'
```

| 统计项 | 基线行数 | 阶段验收目标（Wave 1–3 完成） | 最终验收目标（含 Wave 4） |
| --- | ---: | ---: | ---: |
| `prodWebTs` | 24,853 | ≤ 16,500 | **≤ 15,000** |
| `webCss` | 9,310 | ≤ 8,800 | **≤ 4,500** |
| `prodApi`（含 Prisma） | 19,347 | ≤ 12,000 | **≤ 11,500** |
| `shared` | 160 | 800–1,400（承接公共契约） | **800–1,400** |
| **生产代码合计 (`prodTotal`)** | **53,510** | **≤ 38,500（-28%）** | **≤ 28,000–31,500（-42%～-48%）** |

---

## 4. 核心业务功能回归清单（人工 + 自动化双核）

验收时逐项确认以下核心链路完整可用，无功能删减：

1. **书架与建书**：项目列表、搜索/新建（手动 + AI 建书草案审核应用）、编辑档案、删除项目。
2. **故事筹备与实体设定**：人物 / 地点 / 势力 / 种族 / 道具 / 世界规则 / 世界条目 / 能力 8 大模块的增删改查、状态时间线（`*State`）、规则关联（`*Rule`）、AI 补全草案审改应用。
3. **关系脉络**：人物关系图谱渲染、筛选、连线证据跳转、增删改查。
4. **分卷与章纲规划**：分卷 CRUD、章纲 CRUD、AI 排卷 / 拆章 / 补写草案流式预览、编辑、应用与丢弃。
5. **章节与场景写作工作台**：
   - 章节列表进度点准确显示（缺场景、缺正文、缺摘要、缺交接告警与基线一致）；
   - 场景 CRUD、场景计划/正文/摘要/交接 4 类资源编辑、版本激活、摘要确认、场景拼装正文、场景汇总章摘要；
   - AI 拆场景、AI 写场景计划、AI 起草/润色/重写场景正文、AI 提炼场景摘要与交接、AI 写章正文、AI 写章摘要的流式 SSE、取消、草稿编辑、带反馈重生成、应用与丢弃；
   - 未保存修改离开拦截（unsaved changes guard）正常生效。
6. **书灵案头伴灵**：Live2D 加载、拖拽吸边、纸笺避让、心情同步、点击触发审稿卡片正常，且不触发全工作台重渲。
7. **LLM Provider 设置**：配置增删改、密钥保存与连接测试正常。
8. **溯源完整性**：任意一次 AI 生成完成后，数据库中存在完整关联的 `GenerationTask`、`ContextSnapshot`、`PromptRender`、`GenerationTaskAttempt`、`GeneratedDraft` 记录。

---

## 5. 单任务签收模板

验收每个 `Txx` 时，审查者须核对：
- [ ] 修改文件严格在 `Txx` 规定的 In Scope 内；
- [ ] 无 `any` 滥用、无 `@ts-ignore`、无静默吞错；
- [ ] 新增代码符合周边风格与 `AGENT.md` 边界；
- [ ] 对应 Spec 中全部验收用例已通过且有实测证据。
