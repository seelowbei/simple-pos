import { defineConfig, devices } from "@playwright/test";
import { PORT } from "./e2e/settings.ts";

const address = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  outputDir: "../tmp/e2e-results",
  forbidOnly: !!process.env.CI,
  workers: 1,
  use: { ...devices["Desktop Chrome"], baseURL: address, trace: "retain-on-failure" },
  webServer: {
    command: "node e2e/server.ts",
    url: `${address}/api/health`,
    timeout: 120_000,
  },
});
