import { defineConfig, devices } from "@playwright/test";

// Dedicated ports and database so a run never touches a development server or its data.
const WEB = 3200;
const API = 4200;
const DB = process.env.TEST_DATABASE_URL ?? "postgresql://collab:collab@localhost:5433/collabspace_test";

const shared = {
  APP_URL: `http://localhost:${WEB}`,
  API_INTERNAL_URL: `http://localhost:${API}`,
  NEXT_PUBLIC_REALTIME_URL: `http://localhost:${API}`,
};

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  // One database and one API: run serially so tests stay deterministic.
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${WEB}`, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "chromium", use: devices["Desktop Chrome"] },
    // Slower, so opt in with ALL_BROWSERS=1. The accessibility scan only needs one engine.
    ...(process.env.ALL_BROWSERS
      ? [
          { name: "firefox", use: devices["Desktop Firefox"], testIgnore: /accessibility/ },
          { name: "webkit", use: devices["Desktop Safari"], testIgnore: /accessibility/ },
        ]
      : []),
  ],
  webServer: [
    {
      command: "pnpm --filter @collabspace/api build && pnpm --filter @collabspace/api start",
      url: `http://localhost:${API}/ready`,
      timeout: 120_000,
      env: {
        ...shared,
        NODE_ENV: "test",
        API_PORT: String(API),
        DATABASE_URL: DB,
        SESSION_SECRET: "e2e-session-secret-e2e-session-secret",
        ENCRYPTION_KEY: "0".repeat(64),
        MAIL_DRIVER: "memory",
        STORAGE_DRIVER: "local",
        UPLOAD_DIR: ".data/e2e-uploads",
        AUTO_VERIFY_EMAIL: "true",
        LOG_LEVEL: "warn",
      },
    },
    {
      command: "pnpm --filter @collabspace/web build && pnpm --filter @collabspace/web start",
      url: `http://localhost:${WEB}/login`,
      timeout: 300_000,
      env: { ...shared, PORT: String(WEB) },
    },
  ],
});
