import { defineConfig } from "vitest/config";
import path from "node:path";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: { fileParallelism: false, setupFiles: ["tests/setup.ts"], testTimeout: 20000, hookTimeout: 30000 },
});
