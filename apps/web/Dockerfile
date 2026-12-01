FROM node:20-bullseye-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate && npm install -g typescript@5.9.3
COPY package.json pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY packages/shared/package.json ./packages/shared/package.json
RUN pnpm install
COPY . .
RUN rm -f packages/shared/tsconfig.tsbuildinfo apps/web/tsconfig.tsbuildinfo
RUN pnpm --filter @app/shared build
RUN pnpm --filter @app/web build

FROM nginx:1.31-alpine AS runner
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY nginx/web.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]