# Build from the monorepo root: docker build -f products/spectra/worker/Dockerfile .
FROM node:24-bookworm-slim AS build
WORKDIR /workspace
RUN corepack enable && corepack prepare pnpm@10.30.1 --activate
# The root .dockerignore allows only manifests and Spectra/shared build inputs.
COPY . .
RUN pnpm --filter @kasitek/workspace --filter @kasitek/spectra-worker... install --frozen-lockfile
RUN pnpm --filter @kasitek/spectra-worker... build
RUN pnpm --filter @kasitek/spectra-worker deploy --legacy --prod /out
# Explicit copies retain runtime files even if source ignore rules omit build output.
RUN mkdir -p /out/dist && cp -R products/spectra/worker/dist/. /out/dist/

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
# Managed targets use the operating system trust store.
RUN apt-get update \
  && apt-get install --no-install-recommends -y ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY --from=build /out/package.json ./package.json
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/dist ./dist
RUN mkdir -p /data/artifacts && chown node:node /data/artifacts
USER node
CMD ["node", "dist/index.js"]
