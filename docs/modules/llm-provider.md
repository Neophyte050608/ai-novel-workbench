# LLM Provider 模块

项目 Provider 的排序显式将全局 `NULL` scope 放到最后；请求超时持续覆盖 JSON / SSE 响应体，外部取消信号与内部超时组合，流结束清理 reader；Adapter 禁止自动重定向（`redirect: 'error'`）。

## 模块定位

LLM Provider 是 AI 小说创作工作台的模型接入基础设施。

它负责把本地网关与直连大模型协议统一封装成稳定的后端 Adapter，供 AI 创建小说、故事筹备、卷章规划、章节/场景写作、长期记忆提炼、独立审稿官等生成链路调用。

当前后端支持 **4 类面向用户的 Provider**（`magpie`、`openai_compatible`、`anthropic`、`gemini`）；`mock` Provider 仅用于后端开发与自动化测试。所有 HTTP/SSE 传输基于 Node 原生 `fetch` 与共享底层 `adapters/http-transport.ts` 实现，不引入第三方云厂商 SDK 依赖。

本模块不是普通 Provider CRUD 后台，也不负责小说生成业务本身。

---

## 职责边界

### 负责

1. 管理模型接入配置与启用状态、默认 Provider、baseUrl、模型名及非敏感参数（如超时、默认 maxTokens）。
2. 管理 Gateway Key / API Key 的加密保存、更新、清除与读取（`DatabaseSecretStore`）。
3. 提供统一 Provider Adapter 接口与共享 HTTP/SSE 传输层（`http-transport.ts`）。
4. 支持 `magpie` 本地服务发现、`openai_compatible` / `anthropic` / `gemini` 直连协议适配与 `mock` 测试适配。
5. 支持按 Provider 类型拉取模型列表与执行连接测试（含未保存预览态与已保存 Provider）。
6. 为 `GenerationTask` / `GenerationTaskAttempt` 提供可追溯的 `providerId`、`model`、`temperature`、`tokenUsage`。

### 不负责

1. 不负责 Prompt 拼接与版本管理。
2. 不负责 Context Builder。
3. 不负责章节生成与审稿业务流程。
4. 不负责 ChapterVersion / GeneratedDraft 保存。
5. 不负责 SSE 任务编排与 `GenerationProgressBus`。
6. 不负责 Provider 市场、自动安装网关或计费系统。

生成链路应保持：

```txt
Generation Service
  -> Context Builder
  -> Prompt Render
  -> LLM Provider Service / Adapter
  -> GenerationTask / GenerationTaskAttempt / GeneratedDraft
```

LLM Provider 只承担模型调用适配层。

---

## 当前支持范围（M6 多模型直连已落地）

### 已支持（后端）

1. **Magpie（`magpie`）**：本地网关发现（`/api/hello`）、模型列表（`/v1/models`）、对话补全（`/v1/chat/completions`），仅允许本地 loopback host。
2. **OpenAI Compatible（`openai_compatible`）**：默认 `https://api.openai.com/v1`，`Authorization: Bearer <apiKey>` 鉴权，支持 `/chat/completions`（含 `stream_options: { include_usage: true }`，兼容缺省 usage 的网关）与 `/models`；覆盖 OpenAI、DeepSeek、Moonshot、硅基流动、OpenRouter 以及本地 Ollama / vLLM `/v1` 接口。
3. **Anthropic Native（`anthropic`）**：默认 `https://api.anthropic.com`（自动兼容是否带 `/v1` 后缀），使用 `x-api-key` 与 `anthropic-version: 2023-06-01` 请求头，支持 `/v1/messages`（非流式 + 原生 SSE `message_start` / `content_block_delta` / `message_delta` / `message_stop` / `error`）与 `/v1/models`；多条 `system` 消息按 `\n\n` 合并。
4. **Google Gemini Native（`gemini`）**：默认 `https://generativelanguage.googleapis.com/v1beta`（自动兼容 `/v1beta` / `/v1` 前缀），**仅通过 `x-goog-api-key` 请求头鉴权，严禁将密钥拼入 URL query**；支持 `:generateContent`、`:streamGenerateContent?alt=sse` 与 `/models`（自动剥离 `models/` 前缀并编码模型名）。
5. **Mock（`mock`）**：仅限后端自动化测试使用，用户创建接口拒绝 `mock`；支持脚本化返回单轮/多轮 `toolCalls` 与模拟 `TOOLS_NOT_SUPPORTED`，便于工具循环端到端测试。
6. **统一 Tool Calling 协议适配与 `maxTokens` 安全钳制（TOOL-1 / TOOL-2）**：`GenerateTextInput` / `StreamTextInput` 支持可选 `tools`、`toolChoice`、`role: 'tool'` 与 `assistant.toolCalls`，全适配器（`magpie`、`openai_compatible`、`anthropic`、`gemini`、`mock`）统一透传并解析流式/非流式工具调用，对上游不支持工具调用的错误映射为 `TOOLS_NOT_SUPPORTED` 供 `AiTools` 自动降级；`LlmProviderService` 解析运行时参数时，若配置了 `config.defaultMaxTokens` 则对请求 `maxTokens` 执行安全上限钳制。
7. **密钥与预览安全**：支持 `apiKey` / `clearApiKey` 与既有 `gatewayKey` / `clearGatewayKey` 别名互通；响应同时返回 `hasApiKey` 与 `hasGatewayKey`；预览测连/拉模型在修改 `baseUrl` 或 `type` 时禁止复用已保存密钥，防止跨端点泄露。

### 延后（本阶段不做）

1. 多 Provider 设置页前端 UI（统一汇入 v8 工作台 `book-spirit-v8-desk` 实施，现阶段保持 `apps/web/**` 仅展示既有 Magpie 入口）。
2. 第三方云厂商官方 SDK 依赖、Provider 市场与商业化计费。

---

## 各协议接入与安全规则

### URL 与密钥校验矩阵

| `type` | 默认 `baseUrl` | URL 约束 | 密钥要求 | 鉴权方式 |
| --- | --- | --- | --- | --- |
| `magpie` | `http://127.0.0.1:3425/v1` | 仅允许本地 host（`127.0.0.1` / `localhost` / `::1`） | 可选（未配置时回退本机默认标识 `magpie-ai-novel-workbench`） | `Authorization: Bearer <key>` |
| `openai_compatible` | `https://api.openai.com/v1` | 合法 `http(s)` URL，禁止 userinfo / query / hash | 本地 host 可选；远端 host 必填（且禁止清除密钥或从无密钥本地切远端） | 若有密钥：`Authorization: Bearer <key>` |
| `anthropic` | `https://api.anthropic.com` | 合法 `http(s)` URL，禁止 userinfo / query / hash | 始终必填（不可清除） | `x-api-key` + `anthropic-version: 2023-06-01` |
| `gemini` | `https://generativelanguage.googleapis.com/v1beta` | 合法 `http(s)` URL，禁止 userinfo / query / hash | 始终必填（不可清除） | `x-goog-api-key`（严禁写入 URL query） |

> 非 `magpie` 类型绝不回退使用 `magpie-ai-novel-workbench` 默认值；任何类型的 `config` JSON 均递归拦截 `apiKey` / `gatewayKey` / `token` / `secret` 等敏感键名，强制走 `SecretStore`。

### Magpie 本地服务发现

后端提供 `GET /api/llm-providers/magpie/discover`：

1. 只读 `~/.config/magpie/settings.json` 中的 `port`（不写入配置文件）。
2. 如果读取失败，使用默认端口 `3425`。
3. 请求 `GET http://127.0.0.1:<port>/api/hello`，返回 `name = magpie` 视为检测成功。
4. 自动推导 `baseUrl`：`http://127.0.0.1:<port>/v1`。

### 密钥保密铁律

1. 不明文入库，全部通过 `DatabaseSecretStore` 加密存储在 `SecretCredential`。
2. 不在响应体回显明文或 `secretRef`，仅返回布尔值 `hasApiKey` / `hasGatewayKey`。
3. 不写入 URL query、日志、异常消息或 `GenerationTask.input/output/error`。
4. 预览测试或预览拉取模型列表时，仅当 `providerId` 对应的保存配置与请求的 `type` 和标准化 `baseUrl` 完全一致时，才允许复用已保存密钥。

---

## 数据模型

### Provider 类型

```prisma
enum LLMProviderType {
  magpie
  mock
  openai_compatible
  anthropic
  gemini
}
```

### LLMProvider

```prisma
model LLMProvider {
  id        String          @id @default(cuid())
  projectId String?
  name      String
  type      LLMProviderType
  baseUrl   String?
  model     String
  config    Json?
  secretRef String?
  isDefault Boolean         @default(false)
  isEnabled Boolean         @default(true)
  createdAt DateTime        @default(now())
  updatedAt DateTime        @updatedAt
  deletedAt DateTime?

  project         Project?         @relation(fields: [projectId], references: [id], onDelete: Cascade)
  generationTasks GenerationTask[]

  @@index([projectId, isEnabled])
  @@index([projectId, isDefault])
  @@index([deletedAt])
}
```

### SecretCredential

Gateway Key / API Key 需要独立 SecretStore，不得直接塞入 `LLMProvider.config`。

```prisma
model SecretCredential {
  id             String   @id @default(cuid())
  ref            String   @unique
  encryptedValue String
  iv             String
  authTag        String?
  algorithm      String
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt
}
```

`LLMProvider.secretRef` 建议格式：

```txt
llm-provider:<providerId>:gateway-key
```

所有 schema 变更必须通过 Prisma Migrate，并在 `docs/database/migrations/` 写 migration 文档。

---

## SecretStore 接口

```ts
export interface SecretStore {
  setSecret(ref: string, value: string): Promise<void>
  getSecret(ref: string): Promise<string | null>
  deleteSecret(ref: string): Promise<void>
  hasSecret(ref: string): Promise<boolean>
}
```

第一版建议实现：

```txt
DatabaseSecretStore
```

要求：

1. 使用后端 master key 加密保存。
2. master key 不进入业务表。
3. 本地开发可生成 `.local` master key，并加入 `.gitignore`。
4. 返回给前端时只返回 `hasApiKey` / `hasGatewayKey`。

---

## Adapter 接口

业务模块不得直接调用 Magpie HTTP API，必须通过统一 Adapter。

```ts
export interface LlmProviderAdapter {
  readonly type: LLMProviderType

  generateText(input: GenerateTextInput): Promise<GenerateTextResult>

  streamText(input: StreamTextInput): AsyncIterable<LlmStreamEvent>

  testConnection(input: TestConnectionInput): Promise<TestConnectionResult>
}
```

### 输入

```ts
export type LlmMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export type GenerateTextInput = {
  provider: ResolvedLLMProvider
  messages: LlmMessage[]
  temperature?: number
  maxTokens?: number
  abortSignal?: AbortSignal
  metadata?: {
    projectId?: string
    taskId?: string
    purpose?: string
  }
}
```

### Resolved Provider

Adapter 不直接查数据库，不直接查 Secret。

```ts
export type ResolvedLLMProvider = {
  id: string
  type: 'magpie' | 'openai_compatible' | 'anthropic' | 'gemini' | 'mock'
  name: string
  baseUrl?: string
  model: string
  gatewayKey?: string
  config?: unknown
}
```

### 流式事件

```ts
export type LlmStreamEvent =
  | { type: 'start'; providerId: string; model: string }
  | { type: 'delta'; text: string }
  | { type: 'tool_call'; call: LlmToolCall }
  | { type: 'usage'; tokenUsage: TokenUsage }
  | { type: 'done'; finishReason?: string }
  | { type: 'error'; error: LlmProviderError }
```

---

## API 设计

### Provider CRUD 与动作

```txt
GET    /api/llm-providers
POST   /api/llm-providers
GET    /api/llm-providers/:id
PATCH  /api/llm-providers/:id
DELETE /api/llm-providers/:id
POST   /api/llm-providers/:id/set-default
POST   /api/llm-providers/:id/models
POST   /api/llm-providers/:id/test
```

创建/更新请求同时支持 `apiKey` / `clearApiKey` 与既有 `gatewayKey` / `clearGatewayKey` 别名（不可传冲突值）。返回 Provider 时不得包含明文密钥或 `secretRef`，统一返回 `hasApiKey` 与 `hasGatewayKey`。`POST /api/llm-providers/:id/models` 与 `POST /api/llm-providers/:id/test` 均按已保存的 `provider.type` 路由至对应 Adapter。

### 通用预览端点（支持全部 4 种用户类型）

```txt
POST /api/llm-providers/models
POST /api/llm-providers/test
```

body 支持 `{ type?, baseUrl?, apiKey?, gatewayKey?, providerId?, model? }`（`type` 缺省且有 `providerId` 时继承已保存 Provider 类型，否则默认 `magpie`）：
- `POST /api/llm-providers/models`：按协议拉取上游模型列表。
- `POST /api/llm-providers/test`：按协议发送最小生成请求并返回延迟与连通性结果。
- 当传入 `providerId` 且未传新密钥时，仅在 `type` 与标准化 `baseUrl` 均未变化时才复用已保存密钥，杜绝跨端点密钥泄露。

### Magpie 专用与兼容端点（完整保留）

```txt
GET  /api/llm-providers/magpie/discover
POST /api/llm-providers/magpie/models
POST /api/llm-providers/magpie/test
```

- `GET /api/llm-providers/magpie/discover` 返回 `{ found, baseUrl?, version?, message }`。
- `POST /api/llm-providers/magpie/models` 与 `POST /api/llm-providers/magpie/test` 保持既有契约，仅接受 `magpie` 类型（若显式传入非 `magpie` 类型或非 `magpie` 的 `providerId` 则拒绝）。

---

## 测试连接与错误码

测试连接发送最小生成请求（`Reply with exactly: OK`，`temperature: 0`，`maxTokens: 8`）：

1. HTTP 请求成功（`redirect: 'error'`，超时覆盖整个响应体读取）。
2. Provider 返回非空文本。
3. 能解析 `tokenUsage` 则记录，不能解析不视为失败。

错误必须结构化且严禁泄露密钥：

```ts
type LlmProviderErrorCode =
  | 'MISSING_GATEWAY_KEY'
  | 'INVALID_BASE_URL'
  | 'AUTH_FAILED'
  | 'MODEL_NOT_FOUND'
  | 'TOOLS_NOT_SUPPORTED'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'NETWORK_ERROR'
  | 'PROVIDER_ERROR'
  | 'UNKNOWN'
```

统一 HTTP 状态码映射：`401`/`403` → `AUTH_FAILED`、`404` → `MODEL_NOT_FOUND`、`429` → `RATE_LIMITED`（可重试）、`5xx` → `PROVIDER_ERROR`（可重试）、内部超时 → `TIMEOUT`（可重试）、外部取消 → `ABORTED`（不可重试）。

---

## Mock Provider

Mock Provider 只作为后端开发与自动化测试能力，用户创建 API 拒绝 `type: 'mock'`，也不在设置页展示。

用途：

1. 不接真实模型也能跑通 Adapter 与 `LlmProviderService`。
2. 测试 `GenerationTask` 与 `GenerationAnalyticsService`。
3. 测试 SSE delta 与中断取消。
4. 测试错误处理与重试策略。

---

## 设置页 UI 现状与演进

设置页 UI 使用 Semi Design（开发前查询 Semi Design MCP 或官方文档）。

当前既有前端设置页保持 Magpie 入口不变；多协议 Provider（`openai_compatible` / `anthropic` / `gemini` + `magpie`）设置页 UI 延后至 v8 工作台（`book-spirit-v8-desk`）统一落地，保持如下交互铁律：

1. Magpie 支持“检测本机 Magpie”自动填入 `baseUrl`。
2. 支持调用通用 `models` / `test` 接口拉取模型列表与测连。
3. 保存后 API Key / Gateway Key 永不回显，只显示“已配置 / 未配置”。
4. 测试连接失败显示用户可理解的错误，不暴露堆栈或密钥。
5. 不在正式 UI 中出现技术栈、TODO、接口状态等开发文案。
