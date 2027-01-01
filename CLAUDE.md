# CollabSpace

pnpm monorepo: `apps/api` (Express, Socket.IO, Hocuspocus), `apps/web` (Next.js), `packages/shared`,
`packages/database` (Prisma 7).

## Commands

- `pnpm db:start` (embedded Postgres on 5433), `pnpm db:migrate`, `pnpm db:seed`, `pnpm dev`
- Checks: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `pnpm test:integration`, `pnpm test:e2e`

## Rules

- Never compare roles in controllers; use `can`, `authorize`, `projectAccess`, `taskAccess`.
- Every query is workspace-scoped. Writes to tasks are version-checked and emit through the outbox.
- No paid services, AI features, or fake controls. Do not claim untested things work.
- Do not commit `.env`. Do not deploy or run migrations against production without approval.

Status: [docs/PROGRESS.md](docs/PROGRESS.md). Decisions: [docs/DECISIONS.md](docs/DECISIONS.md).
