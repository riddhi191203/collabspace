# CollabSpace

**Plan. Collaborate. Deliver.** A multi-tenant, real-time project workspace: boards, timelines, documents,
messages and automations that update live, with custom fields, saved templates, browser notifications and
sign-in with GitHub or Google. No AI features and no paid service required.

**[Live demo](https://collabspace-topaz.vercel.app/login)**: sign in as `priya@demo.collabspace.local` with
password `test@123`. It runs on free hosting, so the first load can take about a minute. The data is sample data
that any visitor can change.

![Board](docs/screenshots/board.png)

|                                          |                                            |
| ---------------------------------------- | ------------------------------------------ |
| ![Home](docs/screenshots/home.png)       | ![Timeline](docs/screenshots/timeline.png) |
| ![Sprints](docs/screenshots/sprints.png) | ![Document](docs/screenshots/document.png) |

## Run it locally

Needs Node 22 or newer and pnpm 11 (`corepack enable`). No Docker required.

```bash
pnpm install
pnpm run init-env      # creates .env with fresh secrets
pnpm db:start          # PostgreSQL on port 5433; leave this running
```

In a second terminal:

```bash
pnpm db:generate
pnpm db:migrate
pnpm db:seed           # optional demo workspace
pnpm dev               # web http://localhost:3000, API http://localhost:4000
```

Demo sign-in: `priya@demo.collabspace.local` (owner), `mei@…` (member) or `sam@…` (guest), password
`Demo-Workspace-1`.

Without `AUTO_VERIFY_EMAIL=true`, the verification link for a new account is printed in the API log.

With Docker instead: `docker compose up -d` starts PostgreSQL and Mailpit (do not also run `pnpm db:start`).

## Environment variables

See [.env.example](.env.example) for all of them and [DEPLOYMENT.md](DEPLOYMENT.md) for production values.

## Stack

Next.js 16, React 19, TypeScript, Tailwind 4, TanStack Query, Zustand, dnd-kit, React Flow, FullCalendar,
Recharts, Tiptap, Yjs, Dexie; Express 5, Prisma 7, PostgreSQL, Socket.IO, Hocuspocus, Argon2id, Pino.

## Documentation

[Architecture](ARCHITECTURE.md) · [Database](DATABASE.md) · [API](API.md) · [Real time](REALTIME.md) ·
[Permissions](PERMISSIONS.md) · [Security](SECURITY.md) · [Testing](TESTING.md) · [Deployment](DEPLOYMENT.md) ·
[Free tiers](FREE_TIER.md) · [Design](DESIGN_SYSTEM.md) · [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md)

## Limitations

Single API instance; offline covers tasks only; the board draws every card; not load-tested and not formally audited. See [ROADMAP.md](ROADMAP.md).

## Talking points for interviews

- **Isolation:** query scoping, one policy module, and database constraints as a backstop.
- **Concurrency:** version checks with a conflict UI; advisory locks for reordering and dependency cycles.
- **Reliability:** transactional outbox, PostgreSQL job queue, idempotent offline replay.
- **A bug found by testing:** changes made between page load and socket join were lost; the first join now
  refetches.
- **Trade-off:** one process keeps it simple and free, at the cost of horizontal scaling.

## License

[MIT](LICENSE)
