# Static staging frontends. Admin and Labs use Dockerfile.next server targets.
FROM node:24-bookworm-slim AS build
WORKDIR /workspace
RUN corepack enable && corepack prepare pnpm@10.30.1 --activate
COPY . .
RUN pnpm install --frozen-lockfile
ARG VITE_GROWTH_APP_URL=https://staging-app.kasitek.co.za
ARG VITE_AGENCY_APP_URL=https://staging-portal.kasitek.co.za
ARG VITE_CONSOLE_URL=https://staging-console.kasitek.co.za
ARG VITE_CONSOLE_API_URL=https://staging-console.kasitek.co.za
ARG VITE_OIDC_AUTHORITY=https://staging-auth.kasitek.co.za
ARG VITE_OIDC_CLIENT_ID=kasitek-console-public
ARG VITE_CLOUD_API_BASE
ARG VITE_SPECTRA_API_BASE
ENV VITE_GROWTH_APP_URL=$VITE_GROWTH_APP_URL \
    VITE_AGENCY_APP_URL=$VITE_AGENCY_APP_URL \
    VITE_CONSOLE_URL=$VITE_CONSOLE_URL \
    VITE_CONSOLE_API_URL=$VITE_CONSOLE_API_URL \
    VITE_OIDC_AUTHORITY=$VITE_OIDC_AUTHORITY \
    VITE_OIDC_CLIENT_ID=$VITE_OIDC_CLIENT_ID \
    VITE_CLOUD_API_BASE=$VITE_CLOUD_API_BASE \
    VITE_SPECTRA_API_BASE=$VITE_SPECTRA_API_BASE \
    VITE_CONSOLE_NEXUS_URL=https://staging-cloud.kasitek.co.za \
    VITE_CONSOLE_SPECTRA_URL=https://staging-spectra.kasitek.co.za \
    VITE_CONSOLE_RIPPLE_URL=https://staging-app.kasitek.co.za \
    VITE_CONSOLE_VESSEL_URL=https://staging-portal.kasitek.co.za
RUN pnpm build:shared
RUN pnpm --filter client build
RUN pnpm --filter tenant-portal build
RUN pnpm --filter @kasitek/agent-platform build
RUN pnpm --filter @kasitek/console build
RUN pnpm --filter @kasitek/cloud-web build
RUN pnpm --filter @kasitek/spectra-web build
RUN pnpm --filter @kasitek/docs build

FROM nginx:alpine AS runtime
COPY infra/staging-web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/products/growth/web/build/client /usr/share/nginx/html/growth
COPY --from=build /workspace/products/agency/web/dist /usr/share/nginx/html/agency
COPY --from=build /workspace/products/agents/web/dist /usr/share/nginx/html/agents
COPY --from=build /workspace/apps/console/dist /usr/share/nginx/html/console
COPY --from=build /workspace/products/cloud/web/dist /usr/share/nginx/html/cloud
COPY --from=build /workspace/products/spectra/web/dist /usr/share/nginx/html/spectra
COPY --from=build /workspace/apps/docs/dist /usr/share/nginx/html/docs
EXPOSE 80
