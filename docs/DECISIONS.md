# Decisions

## ADR-001 Modular monolith, two shared packages

One API process keeps transactions, permissions and sockets in one place. The spec suggested more packages; only
code with two consumers was split out (`shared`, `database`).

## ADR-002 PostgreSQL for jobs and events, no Redis

An outbox and a `SKIP LOCKED` queue meet the need without another service or free-tier limit. Revisit when a
second API instance is required.

## ADR-003 Cookie sessions, first-party through a rewrite

Opaque revocable sessions, not JWTs. The web app proxies `/api`, so cookies stay first-party; sockets use
short-lived tickets.

## ADR-004 Events invalidate, REST delivers

Socket events carry IDs only, so permission checks live in one path and payloads cannot leak.

## ADR-005 Embedded PostgreSQL for local development

`pnpm db:start` works without Docker or a system install. Compose is offered as the alternative.

## ADR-006 Prisma 7.10 and TypeScript 5.9

Stayed one major behind the newest to keep the toolchain stable. Versions are pinned by the lockfile.

## ADR-007 Dependency overrides

`effect` and `mysql2` are pinned to patched releases because the Prisma CLI's ranges pulled in advisories.

## ADR-008 CSS motion only

Transitions needed no animation library, so Motion was removed.

## ADR-009 Radix primitives instead of shadcn/ui

Same accessible behaviour, without default styling to undo.
