import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./test/e2e",
  testIgnore: /phase5-real-stack\.spec\.ts/,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  outputDir: ".playwright/results",
  use: {
    baseURL: "http://127.0.0.1:3021",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "pnpm exec vite --port 3021 --strictPort",
      url: "http://127.0.0.1:3021",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      // Also proves the standalone app ignores the demo Lab mode flag.
      command: "pnpm --filter @kasitek/growth exec vite --mode lab --port 3022 --strictPort",
      url: "http://127.0.0.1:3022",
      env: { VITE_DEMO_APP_URL: "http://127.0.0.1:3021" },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: "pnpm --filter @kasitek/agency exec vite --port 3023 --strictPort",
      url: "http://127.0.0.1:3023",
      env: { VITE_DEMO_APP_URL: "http://127.0.0.1:3021" },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: "pnpm --filter @kasitek/demo exec vite --mode lab --port 3024 --strictPort",
      url: "http://127.0.0.1:3024",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
