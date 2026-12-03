# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project rules

Read [AGENT.md](AGENT.md) before changing code. It defines the draft-first workflow, module boundaries, and documentation requirements. For entity API changes, follow [entity-api-principles.md](docs/development/entity-api-principles.md); for new modules, start with [task-breakdown.md](docs/development/task-breakdown.md).

Use Semi Design and check component APIs with the project's `semi-design` MCP or the official docs. Before changing information architecture, page entry points, workspace navigation, novel creation, AI generation flows, or complex grouped forms, show an interaction diagram or description and wait for confirmation. See [interaction-principles.md](docs/development/interaction-principles.md).

## Development commands

Use pnpm `9.15.0` from the repository root. `pnpm start:dev` bootstraps missing `.env` and `apps/api/.env` from `.env.example`, installs dependencies if needed, starts PostgreSQL and Redis with Docker Compose, generates Prisma Client, applies existing migrations, and starts the dev servers. See [local-start.md](docs/development/local-start.md) for requirements and diagnostics.

| Command | Purpose |
| --- | --- |
| `pnpm install` | Install workspace dependencies |
| `pnpm dev` | Run both dev servers after setup (`pnpm dev:web` or `pnpm dev:api` for one) |
| `pnpm doctor` / `pnpm stop` | Diagnose local services / stop Compose infrastructure |
| `pnpm build` | Build the NestJS API and the Vite web app |
| `pnpm typecheck` | Type-check both apps |
| `pnpm lint` | Run Web ESLint and architecture checks; API lint remains a placeholder |
| `pnpm test:web` | Run all web helper/UI contract tests through the API package's `tsx` runner |
| `pnpm db:generate` | Regenerate Prisma Client after schema changes |
| `pnpm db:migrate --name <name>` | Create and apply a development migration (`prisma migrate dev`) |
| `pnpm db:deploy` | Apply existing Prisma migrations without creating one |
| `pnpm db:seed` | Populate taxonomy catalogs and the persisted sample novel on a local database |

The web app runs on `http://localhost:5173`; Vite proxies `/api` to `http://localhost:3000` (health: `/api/health`). Compose exposes PostgreSQL on `55432` and Redis on `6380`.

There is no root `test` script. Use the API package's `tsx` runner for both sets of tests:

```sh
# All API service specs and all web helper/UI contract tests
(cd apps/api && pnpm exec tsx --test src/modules/*/*.spec.ts)
(cd apps/api && pnpm exec tsx --test ../web/test/*.test.ts)

# One spec file, or one test by name
pnpm --filter @ai-novel/api exec tsx --test src/modules/context-builder/context-builder.service.spec.ts
pnpm --filter @ai-novel/api exec tsx --test --test-name-pattern 'defaults to use_ai' ../web/test/projectProfileDraftReview.test.ts
```

`pnpm --filter @ai-novel/api test:llm-provider` is a separate smoke test that writes to a migrated database. Run it against the local dev database.

## Architecture

- **Web:** `apps/web` is a React/Vite app. The bookshelf owns novel selection and creation; planning, worldbuilding, and writing belong to a single `Project` workspace. `app/App.tsx` switches between the bookshelf/workbench and settings; `pages/NovelWorkspacePage.tsx` composes `ProjectShelf`, `ProjectCreatePage`, and `ProjectWorkspace`; `features/projects/workspace/useProjectNavigation.ts` coordinates navigation and unsaved-edit protection. `shared/navigation/workspaceLocation.ts` owns URL/history serialization and local-storage navigation state. `apps/web/scripts/check-architecture.mjs` and Web ESLint enforce the current import and interaction boundaries. Feature API modules use `shared/api/client.ts` rather than building requests in views. Service snapshots use scoped TanStack Query keys from `shared/query`, while editor-local drafts and unsaved protections stay in domain hooks.
- **Writing UI:** Project AI creation and existing-project enrichment use separate review surfaces under `features/projects`. `projectProfileDraftReview.ts` maps reviewed fields into create/apply payloads. `features/chapters/ChapterWorkspace.tsx` brings together chapter versions, scene plans and versions, summaries, handoffs, and scene-to-chapter assembly. `useChapterWorkspaceReads` owns server reads; writing editor sessions remain in their domain hooks. `SceneWorkspace` composes scene views with `sceneWorkspaceModel` and `useSceneChildSession`. Each feature imports its own CSS; tokens live in `app/designTokens.css`, and shared Semi/portal and component styles live in `shared/ui`. Do not restore global phase patch stylesheets or cross-feature stylesheet imports. See [ADR 0008](docs/adr/0008-frontend-style-ownership-and-feature-entries.md). The formal UI prototype is [book-spirit-paper-ink](docs/design/prototypes/book-spirit-paper-ink/README.md); retain this directory as the design source.
- **API and data:** `apps/api/src/main.ts` mounts the NestJS API under `/api`. Controllers delegate to domain services in `src/modules`, which use the injected `PrismaService`. Services enforce project scope and filter soft-deleted resources; the global exception filter produces the error envelope parsed by the web client. `apps/api/prisma/schema.prisma` is the data-model entry point. Add migrations rather than rewriting applied ones, and document significant changes in [docs/database/migrations](docs/database/migrations/README.md).
- **Writing and canon:** Planning, chapter/scene text versions, and story memory are separate records. Creating a version does not inherently make it current. Chapters can assemble active scene versions into a new `ChapterVersion` or roll up confirmed scene summaries into a **draft** `ChapterSummary`. Activating text and confirming canon are separate actions; confirming a summary does not automatically create facts or entity states.
- **Live AI path:** `modules/ai-drafts` implements project-profile generation through `LlmProviderService` and the local Magpie gateway adapter. For a new novel, generation returns a candidate without saving a project or draft; for an existing project, it builds a context preview and saves a pending `GeneratedDraft`. Users review and apply candidates before formal records change. The generic draft regeneration endpoint is a mock, not a fresh model call. The profile flow currently embeds its prompt in the service and does not create task or prompt-render audit records; do not extend that shortcut.
- **Context and planned generation:** `modules/context-builder` selects structured PostgreSQL records by purpose (project profile, chapter, or scene), using confirmed story assets and summaries, relevant plans, and explicitly opted-in candidates. Preview is read-only; the snapshot endpoint persists the payload and source references. Chapter and scene context support does not imply AI text generation. Generation A1 implements internal scene tasks, frozen inputs, attempts, completion/failure/cancellation, draft provenance, trace queries and a read-only reference audit. New references use indexed IDs and application validation; existing foreign keys remain. See [A1 delivery](docs/development/generation-traceability-delivery-2026-12-03.md). Prompt template rendering, real provider orchestration, task SSE, BullMQ workers and author generation controls remain unwired. Shared packages currently define small contracts, not an end-to-end pipeline.

[Novel writing flow](docs/architecture/novel-writing-flow.md) and [generation flow](docs/architecture/generation-flow.md) describe the target architecture. Keep generation traceable through persisted tasks, context snapshots, versioned/rendered prompts, providers, and output versions. Route model calls through provider adapters and follow [prompt versioning](docs/prompts/prompt-versioning.md) for prompt changes.
