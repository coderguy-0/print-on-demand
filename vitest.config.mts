import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const fromRoot = (path: string) =>
  fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      // Mirror the "@/..." path alias from tsconfig.json.
      { find: /^@\//, replacement: fromRoot("./") },
      // Next.js handles `server-only` itself. Outside Next the published
      // package throws on import, so tests swap in an empty module.
      {
        find: /^server-only$/,
        replacement: fromRoot("./tests/stubs/server-only.ts"),
      },
    ],
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
