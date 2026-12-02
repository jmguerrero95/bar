FROM node:20-bullseye-slim AS base
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate && npm install -g typescript@5.9.3

FROM base AS deps
COPY package.json pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY packages/shared/package.json ./packages/shared/package.json
RUN pnpm install --frozen-lockfile 2>/dev/null || pnpm install

FROM base AS build
ENV DATABASE_URL=postgresql://bar:bar@db:5432/bar?schema=public
COPY --from=deps /app /app
COPY . .
RUN rm -f packages/shared/tsconfig.tsbuildinfo
RUN pnpm --filter @app/shared build
RUN cd apps/api && pnpm exec prisma generate --schema=prisma/schema.prisma
RUN pnpm --filter @app/api build

FROM node:20-bullseye-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate && npm install -g typescript@5.9.3
COPY --from=build /app ./
EXPOSE 3000
CMD ["sh", "-c", "cd apps/api && pnpm exec prisma migrate deploy --schema=prisma/schema.prisma && node dist/main"]