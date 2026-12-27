import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  frontendApps,
  sharedFrontendPaths,
} from "./deployment-frontends.mjs";
import { selectApps } from "./select-frontends.mjs";
import { matchesGlob } from "./select-images.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");

function appsForChangedFiles(changed) {
  return Object.entries(frontendApps)
    .filter(([, app]) => {
      const patterns = [...sharedFrontendPaths, ...app.watchPaths];
      return changed.some((file) =>
        patterns.some((pattern) => matchesGlob(file, pattern)),
      );
    })
    .map(([name]) => name);
}

test("Vercel frontend projects preserve existing entries and add the commercial apps", () => {
  assert.deepEqual(Object.keys(frontendApps), [
    "growth",
    "agency",
    "agents",
    "admin",
    "labs",
    "docs",
    "nexus",
    "spectra",
    "console",
    "demo",
  ]);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(frontendApps).map(([name, app]) => [
        name,
        {
          projectName: app.projectName,
          projectEnv: app.projectEnv,
          directory: app.directory,
        },
      ]),
    ),
    {
      growth: {
        projectName: "kasitek",
        projectEnv: "VERCEL_PROJECT_ID_GROWTH",
        directory: "products/growth/web",
      },
      agency: {
        projectName: "kasitek-portal",
        projectEnv: "VERCEL_PROJECT_ID_AGENCY",
        directory: "products/agency/web",
      },
      agents: {
        projectName: "kasitek-agents",
        projectEnv: "VERCEL_PROJECT_ID_AGENTS",
        directory: "products/agents/web",
      },
      admin: {
        projectName: "kasiai-admin",
        projectEnv: "VERCEL_PROJECT_ID_ADMIN",
        directory: "apps/admin-site",
      },
      labs: {
        projectName: "kasitek-app",
        projectEnv: "VERCEL_PROJECT_ID_LABS",
        directory: "apps/labs-site",
      },
      docs: {
        projectName: "kasitek-docs",
        projectEnv: "VERCEL_PROJECT_ID_DOCS",
        directory: "apps/docs",
      },
      nexus: {
        projectName: "kasitek-nexus",
        projectEnv: "VERCEL_PROJECT_ID_NEXUS",
        directory: "products/cloud/web",
      },
      spectra: {
        projectName: "kasitek-spectra",
        projectEnv: "VERCEL_PROJECT_ID_SPECTRA",
        directory: "products/spectra/web",
      },
      console: {
        projectName: "kasitek-console",
        projectEnv: "VERCEL_PROJECT_ID_CONSOLE",
        directory: "apps/console",
      },
      demo: {
        projectName: "kasitek-demo",
        projectEnv: "VERCEL_PROJECT_ID_DEMO",
        directory: "apps/demo",
      },
    },
  );
});

test("new projects watch their application sources, shared packages, and Vercel output routing", () => {
  const expected = [
    ["nexus", "products/cloud/web/src/app/App.tsx"],
    ["spectra", "products/spectra/web/src/App.tsx"],
    ["console", "apps/console/src/App.tsx"],
    ["demo", "apps/demo/src/main.tsx"],
  ];
  for (const [appName, sampleFile] of expected) {
    const app = frontendApps[appName];
    assert.ok(
      app.watchPaths.includes(`/${app.directory}/**`),
      `${appName} watches its directory`,
    );
    assert.ok(
      app.watchPaths.includes("/packages/**"),
      `${appName} watches shared packages`,
    );
    assert.ok(
      app.watchPaths.includes("/scripts/hosting/vercel-output.mjs"),
      `${appName} watches Vercel output routing`,
    );
    assert.deepEqual(appsForChangedFiles([sampleFile]), [appName]);
  }

  const shared = Object.keys(frontendApps);
  assert.deepEqual(appsForChangedFiles(["pnpm-lock.yaml"]), shared);
  assert.deepEqual(
    appsForChangedFiles(["packages/dashboard/src/app.tsx"]),
    shared.filter((name) => name !== "docs"),
  );
  assert.deepEqual(appsForChangedFiles(["scripts/hosting/vercel-output.mjs"]), [
    "growth",
    "agency",
    "agents",
    "docs",
    "nexus",
    "spectra",
    "console",
    "demo",
  ]);
  assert.deepEqual(
    appsForChangedFiles(["products/growth/docs/internal/operations/release-process.md"]),
    [],
  );
});

test("Demo deploys the public app and no separate Lab project is configured", () => {
  assert.equal(frontendApps.demo.projectName, "kasitek-demo");
  assert.equal(frontendApps.demo.directory, "apps/demo");
  assert.equal(
    Object.keys(frontendApps).some((name) => /lab/i.test(name) && name !== "labs"),
    false,
  );
  const demoPackage = JSON.parse(
    readFileSync(join(repoRoot, "apps/demo/package.json"), "utf8"),
  );
  assert.equal(demoPackage.scripts.build, "tsc --noEmit && vite build");
});

test("selection handles explicit apps, dispatch, first-push fallback, and empty diffs", () => {
  assert.deepEqual(
    selectApps({
      explicitApps: "nexus, spectra ,console,demo,nexus",
      eventName: "workflow_dispatch",
    }),
    ["nexus", "spectra", "console", "demo"],
  );
  assert.throws(
    () =>
      selectApps({
        explicitApps: "nexus,unknown",
        eventName: "workflow_dispatch",
      }),
    /Unknown frontend app\(s\): unknown/,
  );
  assert.deepEqual(
    selectApps({ eventName: "workflow_dispatch" }),
    Object.keys(frontendApps),
  );
  assert.deepEqual(
    selectApps({ base: "", head: "HEAD", eventName: "push" }),
    Object.keys(frontendApps),
  );
  assert.deepEqual(
    selectApps({ base: "0".repeat(40), head: "HEAD", eventName: "push" }),
    Object.keys(frontendApps),
  );
  assert.deepEqual(
    selectApps({ base: "HEAD", head: "HEAD", eventName: "push" }),
    [],
  );
});

test("frontend selection CLI emits matrix entries for the new projects", () => {
  const result = spawnSync(
    process.execPath,
    [join(here, "select-frontends.mjs")],
    {
      cwd: repoRoot,
      encoding: "utf8",
      env: {
        ...process.env,
        EVENT_NAME: "workflow_dispatch",
        APPS: "nexus,spectra,console,demo",
        GITHUB_OUTPUT: "",
      },
    },
  );
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  assert.deepEqual(payload.selected, ["nexus", "spectra", "console", "demo"]);
  assert.deepEqual(payload.matrix.include, [
    {
      app: "nexus",
      project_name: "kasitek-nexus",
      project_env: "VERCEL_PROJECT_ID_NEXUS",
      directory: "products/cloud/web",
    },
    {
      app: "spectra",
      project_name: "kasitek-spectra",
      project_env: "VERCEL_PROJECT_ID_SPECTRA",
      directory: "products/spectra/web",
    },
    {
      app: "console",
      project_name: "kasitek-console",
      project_env: "VERCEL_PROJECT_ID_CONSOLE",
      directory: "apps/console",
    },
    {
      app: "demo",
      project_name: "kasitek-demo",
      project_env: "VERCEL_PROJECT_ID_DEMO",
      directory: "apps/demo",
    },
  ]);
});

test("frontend deploy workflow references every project secret and lists every app input", () => {
  const workflow = readFileSync(
    join(repoRoot, ".github/workflows/deploy-frontends.yml"),
    "utf8",
  );
  for (const app of Object.values(frontendApps)) {
    const reference = `${app.projectEnv}: \${{ secrets.${app.projectEnv} }}`;
    assert.ok(workflow.includes(reference), `missing ${reference}`);
  }
  const description = workflow.match(
    /description: "Comma-separated apps \(([^)]+)\); blank = all"/,
  );
  assert.ok(description, "workflow input description exists");
  assert.deepEqual(description[1].split(","), Object.keys(frontendApps));
});
