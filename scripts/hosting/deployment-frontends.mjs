/**
 * Vercel frontend projects deployed by the frontend CD workflow.
 *
 * Production frontends build with the Vercel CLI in GitHub Actions after the
 * production environment approval. Staging static frontends are built into the
 * staging-web image group handled by the main deploy workflow.
 */
export const frontendApps = {
  growth: {
    projectName: "kasitek",
    projectEnv: "VERCEL_PROJECT_ID_GROWTH",
    directory: "products/growth/web",
    watchPaths: [
      "/products/growth/web/**",
      "/packages/**",
      "/scripts/hosting/vercel-output.mjs",
    ],
  },
  agency: {
    projectName: "kasitek-portal",
    projectEnv: "VERCEL_PROJECT_ID_AGENCY",
    directory: "products/agency/web",
    watchPaths: [
      "/products/agency/web/**",
      "/packages/**",
      "/scripts/hosting/vercel-output.mjs",
    ],
  },
  agents: {
    projectName: "kasitek-agents",
    projectEnv: "VERCEL_PROJECT_ID_AGENTS",
    directory: "products/agents/web",
    watchPaths: [
      "/products/agents/web/**",
      "/packages/**",
      "/scripts/hosting/vercel-output.mjs",
    ],
  },
  admin: {
    projectName: "kasiai-admin",
    projectEnv: "VERCEL_PROJECT_ID_ADMIN",
    directory: "apps/admin-site",
    watchPaths: ["/apps/admin-site/**", "/packages/**"],
  },
  labs: {
    projectName: "kasitek-app",
    projectEnv: "VERCEL_PROJECT_ID_LABS",
    directory: "apps/labs-site",
    watchPaths: ["/apps/labs-site/**", "/packages/**"],
  },
  docs: {
    projectName: "kasitek-docs",
    projectEnv: "VERCEL_PROJECT_ID_DOCS",
    directory: "apps/docs",
    watchPaths: [
      "/apps/docs/**",
      "/packages/docs-help/**",
      "/scripts/verify-docs.mjs",
      "/scripts/hosting/vercel-output.mjs",
    ],
  },
  nexus: {
    projectName: "kasitek-nexus",
    projectEnv: "VERCEL_PROJECT_ID_NEXUS",
    directory: "products/cloud/web",
    watchPaths: [
      "/products/cloud/web/**",
      "/packages/**",
      "/scripts/hosting/vercel-output.mjs",
    ],
  },
  spectra: {
    projectName: "kasitek-spectra",
    projectEnv: "VERCEL_PROJECT_ID_SPECTRA",
    directory: "products/spectra/web",
    watchPaths: [
      "/products/spectra/web/**",
      "/packages/**",
      "/scripts/hosting/vercel-output.mjs",
    ],
  },
  console: {
    projectName: "kasitek-console",
    projectEnv: "VERCEL_PROJECT_ID_CONSOLE",
    directory: "apps/console",
    watchPaths: [
      "/apps/console/**",
      "/packages/**",
      "/scripts/hosting/vercel-output.mjs",
    ],
  },
  // Public Demo only. Demo Lab is built locally with `--mode lab` and is not
  // exposed by the deployed Demo project.
  demo: {
    projectName: "kasitek-demo",
    projectEnv: "VERCEL_PROJECT_ID_DEMO",
    directory: "apps/demo",
    watchPaths: [
      "/apps/demo/**",
      "/packages/**",
      "/scripts/hosting/vercel-output.mjs",
    ],
  },
};

export const sharedFrontendPaths = [
  "/package.json",
  "/pnpm-lock.yaml",
  "/pnpm-workspace.yaml",
  "/tsconfig.shared.json",
];
