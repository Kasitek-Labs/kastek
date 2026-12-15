import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./test/e2e",
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  outputDir: ".playwright/results",
  use: {
    baseURL: "http://127.0.0.1:3022",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "pnpm exec vite --port 3022",
    url: "http://127.0.0.1:3022",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
