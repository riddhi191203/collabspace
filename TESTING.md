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

- Unit and integration: 61 of 61 passed.
- End to end: 10 of 10 in Chromium. In Firefox all 8 journeys passed. In WebKit 7 of 8 passed first time; the
  document-editing one failed once, then passed 6 repeats, and the eighth needed a selector fix in the test.
- Accessibility: axe reports no WCAG 2.1 A or AA violations on the public pages, every workspace and project view
  and the task drawer, light and dark. Calendar day cells are excluded. No manual screen reader testing.
- Typecheck, lint and format check: clean.
- Docker: both images build; migrations, health checks, sign-up with email through Mailpit and sign-in worked.

Run the other engines with `ALL_BROWSERS=1 pnpm test:e2e` after `pnpm exec playwright install firefox webkit`.

## Performance (same machine, production build, local database)

| Lighthouse 12   | Performance | Largest paint | Blocking time | Layout shift |
| --------------- | :---------: | :-----------: | :-----------: | :----------: |
| Landing desktop |     100     |     0.8 s     |     0 ms      |      0       |
| Landing mobile  |     89      |     3.8 s     |     40 ms     |      0       |
| Sign-in desktop |     100     |     0.8 s     |     0 ms      |      0       |
| Sign-in mobile  |     87      |     3.9 s     |    140 ms     |      0       |

Mobile figures use Lighthouse's simulated slow network and slow processor.

With one project of 1,000 tasks, over 40 requests each: task list 56 ms at the median (62 ms at the 95th
percentile), search 15 ms, project and session reads under 10 ms. The list view showed its first row in 0.8 s and
the board in 0.7 s. This is one user on one machine, not a load test, and hosted latency will be higher.

Not done: load testing, and tests against real Supabase or Resend.

Integration runs print a `pg` deprecation warning that originates in Prisma's transaction runner.
