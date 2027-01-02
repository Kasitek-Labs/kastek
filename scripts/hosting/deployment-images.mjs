/**
 * Container image groups built and deployed by the GitHub Actions CD workflow.
 *
 * Each group produces one immutable image (tagged with the source commit SHA)
 * from the monorepo root or a self-contained subdirectory. Compose services
 * listed on a group share that image and are updated together in Coolify.
 *
 * Ory identity image groups are marked `buildInDeployJob`: their build contexts
 * are rendered from production environment secrets inside the approved
 * production deploy job instead of the standard image matrix.
 */
export const imageRegistry = "ghcr.io/kasitek-labs";

export const imageGroups = {
  "growth-api": {
    image: "kastek-growth-api",
    composeServices: ["growth-api", "growth-analytics-worker"],
    watchServices: ["growth-api", "growth-analytics-worker"],
    health: {
      production: ["https://api.kasitek.co.za/health"],
    },
    context: ".",
    dockerfile: "infra/backend/Dockerfile",
    buildArgs: {
      SERVICE_PACKAGE: "@kasitek/growth-core",
      SERVICE_PATH: "products/growth/api",
    },
  },
  "agency-api": {
    image: "kastek-agency-api",
    composeServices: ["agency-api", "agency-analytics-worker"],
    watchServices: ["agency-api", "agency-analytics-worker"],
    health: {
      production: ["https://api-tenants.kasitek.co.za/health"],
    },
    context: ".",
    dockerfile: "infra/backend/Dockerfile",
    buildArgs: {
      SERVICE_PACKAGE: "@kasitek/agency-tenants",
      SERVICE_PATH: "products/agency/api",
    },
  },
  "analytics-api": {
    image: "kastek-analytics-api",
    composeServices: ["analytics-api", "analytics-worker"],
    watchServices: ["analytics-api", "analytics-worker"],
    health: {
      production: ["https://analytics-api.kasitek.co.za/health/ready"],
    },
    context: ".",
    dockerfile: "infra/backend/Dockerfile",
    buildArgs: {
      SERVICE_PACKAGE: "@kasitek/analytics",
      SERVICE_PATH: "services/analytics",
    },
  },
  "operations-api": {
    image: "kastek-operations-api",
    composeServices: ["operations-api", "operations-worker"],
    watchServices: ["operations-api", "operations-worker"],
    health: {
      production: ["https://ops-api.kasitek.co.za/health/ready"],
    },
    context: ".",
    dockerfile: "infra/backend/Dockerfile",
    buildArgs: {
      SERVICE_PACKAGE: "@kasitek/operations",
      SERVICE_PATH: "services/operations",
    },
  },
  "product-telemetry-api": {
    image: "kastek-product-telemetry-api",
    composeServices: ["product-telemetry-api"],
    watchServices: ["product-telemetry-api"],
    health: {
      production: ["https://telemetry-api.kasitek.co.za/health"],
    },
    context: ".",
    dockerfile: "infra/backend/Dockerfile",
    buildArgs: {
      SERVICE_PACKAGE: "@kasitek/product-telemetry",
      SERVICE_PATH: "services/product-telemetry",
    },
  },
  billing: {
    image: "kastek-billing",
    composeServices: ["billing-api", "billing-worker"],
    watchPaths: [
      "/services/billing/src/**",
      "/services/billing/migrations/**/*.sql",
      "/services/billing/package.json",
      "/services/billing/tsconfig.json",
      "/packages/contracts/src/**",
      "/packages/contracts/package.json",
      "/packages/contracts/tsconfig.json",
      "/packages/server-support/src/**",
      "/packages/server-support/package.json",
      "/packages/server-support/tsconfig.json",
      "/package.json",
      "/pnpm-lock.yaml",
      "/pnpm-workspace.yaml",
      "/tsconfig.shared.json",
      "/infra/backend/Dockerfile",
      "/infra/backend/Dockerfile.dockerignore",
    ],
    health: {
      production: ["https://billing.kasitek.co.za/health/ready"],
    },
    context: ".",
    dockerfile: "infra/backend/Dockerfile",
    buildArgs: {
      SERVICE_PACKAGE: "@kasitek/billing",
      SERVICE_PATH: "services/billing",
    },
  },
  "cloud-api": {
    image: "kastek-cloud-api",
    composeServices: ["cloud-api"],
    watchServices: ["cloud-api"],
    health: {
      production: ["https://cloud-api.kasitek.co.za/health"],
    },
    context: ".",
    dockerfile: "products/cloud/api/Dockerfile",
    buildArgs: {},
  },
  "spectra-api": {
    image: "kastek-spectra-api",
    composeServices: ["spectra-api"],
    watchServices: ["spectra-api"],
    health: {
      production: ["https://spectra-api.kasitek.co.za/health"],
    },
    context: ".",
    dockerfile: "products/spectra/api/Dockerfile",
    buildArgs: {},
  },
  "spectra-worker": {
    image: "kastek-spectra-worker",
    composeServices: ["spectra-worker"],
    watchServices: ["spectra-worker"],
    context: ".",
    dockerfile: "products/spectra/worker/Dockerfile",
    buildArgs: {},
  },
  "growth-migrate": {
    image: "kastek-growth-migrate",
    composeServices: [],
    watchPaths: [
      "/products/growth/database/prisma/schema.prisma",
      "/products/growth/database/prisma/migrations/**/*.sql",
      "/products/growth/database/prisma.config.ts",
      "/products/growth/database/package.json",
      "/infra/growth-migrate/**/*",
      "/package.json",
      "/pnpm-lock.yaml",
      "/pnpm-workspace.yaml",
      "/tsconfig.shared.json",
    ],
    context: ".",
    dockerfile: "infra/growth-migrate/Dockerfile",
    buildArgs: {},
  },
  backups: {
    image: "kastek-backups",
    composeServices: ["backup"],
    watchPaths: ["/infra/backups/**"],
    context: ".",
    dockerfile: "infra/backups/Dockerfile",
    buildArgs: {},
  },
  "otel-collector": {
    image: "kastek-otel-collector",
    composeServices: ["otel-collector"],
    watchServices: ["otel-collector"],
    context: "infra/observability/otel-collector",
    dockerfile: "infra/observability/otel-collector/Dockerfile",
    buildArgs: {},
  },
  "staging-web": {
    image: "kastek-staging-web",
    composeServices: ["static-web"],
    stagingOnly: true,
    watchPaths: [
      "/products/growth/web/**",
      "/products/agency/web/**",
      "/packages/**",
      "/infra/staging-web/**",
      "/package.json",
      "/pnpm-lock.yaml",
      "/pnpm-workspace.yaml",
      "/tsconfig.shared.json",
    ],
    context: ".",
    dockerfile: "infra/staging-web/Dockerfile",
    buildArgs: {},
  },
  "ory-kratos": {
    image: "kastek-ory-kratos",
    composeServices: ["ory-kratos"],
    ory: true,
    buildInDeployJob: true,
    renderContext: "kratos",
    health: {
      production: ["https://auth.kasitek.co.za/health/ready"],
    },
    watchPaths: [
      "/infra/identity-ory/**",
      "/scripts/hosting/build-ory-images.mjs",
    ],
    context: ".",
    dockerfile: "infra/identity-ory/production/Dockerfile.kratos",
    buildArgs: {},
  },
  "ory-hydra": {
    image: "kastek-ory-hydra",
    composeServices: ["ory-hydra"],
    ory: true,
    buildInDeployJob: true,
    renderContext: "hydra",
    health: {
      production: ["https://auth.kasitek.co.za/.well-known/openid-configuration"],
    },
    watchPaths: [
      "/infra/identity-ory/**",
      "/scripts/hosting/build-ory-images.mjs",
    ],
    context: ".",
    dockerfile: "infra/identity-ory/production/Dockerfile.hydra",
    buildArgs: {},
  },
  "ory-bridge": {
    image: "kastek-ory-bridge",
    composeServices: ["ory-bridge"],
    ory: true,
    buildInDeployJob: true,
    renderContext: "bridge",
    watchPaths: [
      "/infra/identity-ory/**",
      "/scripts/hosting/build-ory-images.mjs",
    ],
    context: ".",
    dockerfile: "infra/identity-ory/production/Dockerfile.bridge",
    buildArgs: {},
  },
  "ory-ui": {
    image: "kastek-ory-ui",
    composeServices: ["ory-ui"],
    ory: true,
    buildInDeployJob: true,
    renderContext: "ui",
    health: {
      production: ["https://auth.kasitek.co.za/login"],
    },
    watchPaths: [
      "/infra/identity-ory/**",
      "/scripts/hosting/build-ory-images.mjs",
    ],
    context: ".",
    dockerfile: "infra/identity-ory/production/Dockerfile.ui",
    buildArgs: {},
  },
  "ory-proxy": {
    image: "kastek-ory-proxy",
    composeServices: ["ory-proxy"],
    ory: true,
    buildInDeployJob: true,
    renderContext: "proxy",
    health: {
      production: [
        "https://auth.kasitek.co.za/health/ready",
        "https://auth.kasitek.co.za/.well-known/openid-configuration",
      ],
    },
    watchPaths: [
      "/infra/identity-ory/**",
      "/scripts/hosting/build-ory-images.mjs",
    ],
    context: ".",
    dockerfile: "infra/identity-ory/production/Dockerfile.proxy",
    buildArgs: {},
  },
};

/**
 * One-shot migration services inserted into a Coolify compose stack before the
 * application containers start. Each service clones its parent's environment
 * and network, runs to completion, and gates the application via depends_on.
 *
 * Growth's Prisma migration runs from its packaged `growth-migrate` image
 * command; the other images already contain their compiled migration entrypoint.
 */
export const migrationJobs = {
  "growth-api": {
    service: "growth-migrate",
    imageGroup: "growth-migrate",
  },
  "billing-api": {
    service: "billing-migrate",
    command: [
      "sh",
      "-c",
      "node dist/migrate-main.js && node dist/seed-main.js",
    ],
  },
  "analytics-api": {
    service: "analytics-migrate",
    command: ["node", "dist/migrate-main.js"],
  },
  "operations-api": {
    service: "operations-migrate",
    command: ["node", "dist/migrate-main.js"],
  },
  "product-telemetry-api": {
    service: "product-telemetry-migrate",
    command: ["node", "dist/migrate-main.js"],
  },
  "cloud-api": {
    service: "cloud-migrate",
    command: ["node", "dist/composition/migrate.js"],
  },
  "spectra-api": {
    service: "spectra-migrate",
    command: ["node", "dist/composition/migrate.js"],
  },
};

export function imageReference(groupName, tag) {
  const group = imageGroups[groupName];
  if (!group) throw new Error(`Unknown image group: ${groupName}`);
  if (!tag) throw new Error("An image tag is required");
  return `${imageRegistry}/${group.image}:${tag}`;
}
