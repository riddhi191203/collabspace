# Testing

| Command                 | Covers                                                                                                     | Needs                                                     |
| ----------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `pnpm test`             | Permission policy, dependency graph, automation conditions, sprint metrics                                 | nothing                                                   |
| `pnpm test:integration` | API, authorisation, concurrency, jobs, sockets, Yjs against real PostgreSQL                                | database running                                          |
| `pnpm test:e2e`         | Two-browser collaboration, revocation, shared editing, offline sync and conflict, onboarding, phone layout | database running, `pnpm exec playwright install chromium` |

Integration and end-to-end tests use `collabspace_test` and wipe it; they refuse a database whose name does not
end in `_test`. Mail goes to memory, so nothing is sent.

`pnpm test:e2e` uses ports 3200 and 4200 and rebuilds `apps/web/.next` with those addresses. Run `pnpm build`
again before `pnpm start`.

## Last local run (1 January 2027, Windows 11, Node 24)

- Unit and integration: 46 of 46 passed.
- End to end (Chromium): 7 of 7 passed.
- Typecheck, lint and format check: clean. `pnpm audit`: no known vulnerabilities.

GitHub Actions passed on Ubuntu for commit `13a80aa`: the same checks, both builds and the audit.

Not done: Docker images have not been built, no other browsers, no automated
accessibility scan, no load or performance measurement, no test against real Neon, Supabase or Resend.

Integration runs print a `pg` deprecation warning that originates in Prisma's transaction runner.
