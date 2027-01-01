# Build from the repository root: docker build -f apps/web/Dockerfile .
FROM node:24-bookworm-slim
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/database/package.json packages/database/
RUN pnpm install --frozen-lockfile --filter "@collabspace/web..."
COPY apps/web apps/web
COPY packages/shared packages/shared

# Next.js bakes these into the build, so they are build arguments.
ARG API_INTERNAL_URL=http://api:4000
ARG NEXT_PUBLIC_REALTIME_URL=http://localhost:4000
RUN API_INTERNAL_URL=$API_INTERNAL_URL NEXT_PUBLIC_REALTIME_URL=$NEXT_PUBLIC_REALTIME_URL pnpm --filter @collabspace/web build

ENV NODE_ENV=production
USER node
WORKDIR /app/apps/web
EXPOSE 3000
CMD ["node_modules/.bin/next", "start"]
