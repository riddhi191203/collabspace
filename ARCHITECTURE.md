# Architecture

A modular monolith: one API process, one web app, one PostgreSQL database.

```mermaid
flowchart LR
  B[Browser] -->|REST /api/v1 via rewrite| W[Next.js web]
  W --> A
  B -->|Socket.IO events| A
  B -->|Yjs over /collab| A
  subgraph A[API process]
    R[Express routes] --> S[Domain modules]
    S --> O[(Outbox + Job tables)]
    K[Worker tick] --> O
    K --> RT[Socket rooms]
  end
  S --> D[(PostgreSQL)]
  S --> F[Storage driver]
  K --> M[Mail driver]
```

## Layout

| Path                    | Contents                                                                                                                    |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/modules`  | One file per domain: auth, workspaces, projects, tasks, planning, messaging, documents, automations, files, inbox, external |
| `apps/api/src/lib`      | Auth, access checks, events, jobs, mail, storage, crypto, errors                                                            |
| `apps/api/src/realtime` | Socket.IO and Hocuspocus                                                                                                    |
| `apps/web/src`          | Next.js App Router pages, components, client libraries                                                                      |
| `packages/shared`       | Permission policy, Zod schemas, dependency graph, automation and metric logic, socket types                                 |
| `packages/database`     | Prisma schema, migrations, client factory, seed                                                                             |

## Rules the code follows

- **One policy.** `packages/shared/src/permissions.ts` decides; controllers call `authorize`, `projectAccess` or
  `taskAccess`. The web app imports the same file only to hide controls.
- **Tenant scoping.** Every query filters by workspace. Composite foreign keys stop a task or dependency from
  pointing across workspaces even if application code is wrong.
- **Optimistic concurrency.** Writes carry `version`; a stale one returns 409 with the current record.
- **Transactional outbox.** A change and its event are committed together, then published. Events are hints to
  refetch, so REST stays the source of truth.
- **Jobs in PostgreSQL.** Claimed with `FOR UPDATE SKIP LOCKED`, retried up to 5 times. No Redis.
- **Idempotency.** Offline replays send `Idempotency-Key`.

## Limits of this design

Single API instance. Scaling out needs a Socket.IO adapter, Hocuspocus Redis extension and a shared rate-limit
store. Search uses PostgreSQL full-text indexes. Decisions and their reasons are in [docs/DECISIONS.md](docs/DECISIONS.md).
