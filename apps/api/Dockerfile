# Build from the repository root: docker build -f apps/api/Dockerfile .
FROM node:24-bookworm-slim AS base
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/database/package.json packages/database/

# Also used to run migrations: it keeps the Prisma CLI.
FROM base AS build
RUN pnpm install --frozen-lockfile --filter "@collabspace/api..."
COPY apps/api apps/api
COPY packages packages
RUN pnpm --filter @collabspace/database generate && pnpm --filter @collabspace/api build

FROM base AS runtime
ENV NODE_ENV=production
RUN pnpm install --frozen-lockfile --prod --filter "@collabspace/api..."
COPY --from=build /app/apps/api/dist apps/api/dist
RUN mkdir -p .data/uploads && chown -R node:node .data
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://localhost:'+(process.env.PORT||process.env.API_PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/api/dist/server.js"]
