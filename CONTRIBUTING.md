# Contributing

1. Set up as in the [README](README.md).
2. Branch from `main`.
3. Keep authorisation in `packages/shared/src/permissions.ts` and validation in `schemas.ts`.
4. Schema changes: edit `schema.prisma`, then `pnpm --filter @collabspace/database migrate:dev --name what_changed`.
   Never edit an applied migration.
5. Before a pull request: `pnpm format && pnpm lint && pnpm typecheck && pnpm test && pnpm test:integration`,
   and `pnpm test:e2e` for changes people can see.
6. A feature is done when it has server checks, error, loading and empty states, works on a phone, and is tested
   and documented.
