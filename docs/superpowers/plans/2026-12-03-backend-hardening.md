# Backend hardening implementation plan

**Goal:** Fix all 14 findings from the approved backend adversarial review.

**Architecture:** Keep domain services responsible for their records. Validate writes against explicit DTO field schemas, enforce live parent boundaries, and pass transaction clients into domain methods used by AI draft application. Preserve text revisions as new records. Keep the single-owner deployment on loopback.

**Tech stack:** NestJS, TypeScript, Prisma, PostgreSQL, Node test runner.

The user approved all review fixes on 2026-12-03. Execution stays in this workspace; concurrent frontend edits must be preserved. No migration is required for these fixes.

- [x] Add regression tests for controlled fields, parent deletion, immutable revisions, draft transactions, summary confirmation, context fidelity, hierarchy cycles, provider selection and response-body timeout. Verify they fail against the reviewed implementation.
- [x] Add shared runtime write validation using explicit DTO schemas; apply it to entity and provider writes. Preserve JSON fields as JSON, and reject relation operations and controlled fields.
- [x] Bind API and Compose ports to loopback; accept only configured web origins and localhost request hosts.
- [x] Make version PATCH create a new revision, retain original content and source history, and invalidate confirmation after summary or handoff content edits.
- [x] Make draft lifecycle changes transactional with row locking and domain services using the transaction client. Make plan-to-chapter creation transactional with locking.
- [x] Enforce live Project/Chapter/Scene parent chains and clear current pointers when plans or versions are deleted.
- [x] Check the complete ancestor chain for hierarchical parents.
- [x] Correct provider null ordering and URL input validation; keep timeout/cancellation active through JSON or stream consumption.
- [x] Preserve user instructions and domain-specific asset fields in context.
- [x] Run backend tests, isolated PostgreSQL integration checks, API typecheck/build, affected web contract tests and diff checks.
- [x] Document changed API behavior and update the task breakdown with verified results.
