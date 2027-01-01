import { defineConfig } from "vitest/config";

const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgresql://collab:collab@localhost:5433/collabspace_test";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "unit", include: ["packages/*/src/**/*.test.ts"] } },
      {
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: "tests/integration/global-setup.ts",
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
          env: {
            NODE_ENV: "test",
            DATABASE_URL: TEST_DB,
            SESSION_SECRET: "test-session-secret-test-session-secret",
            ENCRYPTION_KEY: "11".repeat(32),
            APP_URL: "http://localhost:3000",
            MAIL_DRIVER: "memory",
            STORAGE_DRIVER: "local",
            UPLOAD_DIR: ".data/test-uploads",
            AUTO_VERIFY_EMAIL: "false",
          },
        },
      },
    ],
  },
});
