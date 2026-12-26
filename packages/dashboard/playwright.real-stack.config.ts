import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./test/e2e",
  testMatch: /phase5-real-stack\.spec\.ts/,
  timeout: 240_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  outputDir: ".playwright/real-stack-results",
  use: {
    baseURL: "http://127.0.0.1:3032",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
