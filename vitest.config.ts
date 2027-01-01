import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["./test/setup.ts"],
    // sharp/pdf rendering tests take seconds on slow machines; 5s default flakes.
    testTimeout: 30_000,
  },
});
