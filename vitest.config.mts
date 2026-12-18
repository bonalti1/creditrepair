import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // A clean embedded Postgres runs the entire migration chain in database suite setup.
  test: { hookTimeout: 60000, environment: "node", include: ["src/**/*.test.ts", "content/**/*.test.ts"] },
});
