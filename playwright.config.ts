import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./web/e2e",
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4100",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: "HOST=127.0.0.1 PORT=4100 DATABASE_PATH=/tmp/personal-compass-e2e-$$.db npm start",
    url: "http://127.0.0.1:4100/api/health",
    reuseExistingServer: true,
    timeout: 30_000,
  },
});
