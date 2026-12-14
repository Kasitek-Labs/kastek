# Builds the static Growth, Agency and Agents frontends for the staging edge.
# Production frontends are deployed to Vercel by the frontend CD workflow.
FROM node:24-bookworm-slim AS build
WORKDIR /workspace
RUN corepack enable && corepack prepare pnpm@10.30.1 --activate
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm build:shared
RUN pnpm --filter client build
RUN pnpm --filter tenant-portal build
ARG VITE_GROWTH_APP_URL=https://staging-app.kasitek.co.za
ARG VITE_AGENCY_APP_URL=https://staging-portal.kasitek.co.za
ENV VITE_GROWTH_APP_URL=$VITE_GROWTH_APP_URL \
    VITE_AGENCY_APP_URL=$VITE_AGENCY_APP_URL
RUN pnpm --filter @kasitek/agent-platform build

FROM nginx:alpine AS runtime
COPY infra/staging-web/nginx.conf /etc/nginx/conf.d/default.conf
COPY infra/staging-web/admin /usr/share/nginx/html/admin
COPY --from=build /workspace/products/growth/web/build/client /usr/share/nginx/html/growth
COPY --from=build /workspace/products/agency/web/dist /usr/share/nginx/html/agency
COPY --from=build /workspace/products/agents/web/dist /usr/share/nginx/html/agents
EXPOSE 80
