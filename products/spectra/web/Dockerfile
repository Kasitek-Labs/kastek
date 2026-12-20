# Build from the monorepo root. No identity or runner secrets enter this image.
FROM node:24-bookworm-slim AS build
WORKDIR /workspace
RUN corepack enable && corepack prepare pnpm@10.30.1 --activate
COPY . .
RUN pnpm --filter @kasitek/workspace --filter @kasitek/spectra-web... install --frozen-lockfile
RUN pnpm --filter @kasitek/spectra-web build

FROM nginx:stable-alpine AS runtime
ENV SPECTRA_API_UPSTREAM=http://spectra-api:4180
ENV NGINX_ENVSUBST_FILTER=SPECTRA_API_UPSTREAM
COPY products/spectra/web/hosting/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /workspace/products/spectra/web/dist /usr/share/nginx/html
EXPOSE 8080
