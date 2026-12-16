# Applies reviewed Growth Prisma migrations as a one-shot pre-deploy job.
# The build stage packages @kasitek/database with the pinned Prisma CLI.
FROM node:24-bookworm-slim AS build
WORKDIR /workspace
RUN corepack enable && corepack prepare pnpm@10.30.1 --activate
COPY . .
RUN pnpm --filter @kasitek/database... install --frozen-lockfile \
    && pnpm --filter @kasitek/database deploy --legacy /out

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production TZ=UTC
COPY --from=build --chown=node:node /out/ ./
USER node
CMD ["sh", "-c", "DIRECT_URL=\"$DATABASE_URL\" ./node_modules/.bin/prisma migrate deploy"]
