import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (path: string) => fileURLToPath(new URL(`./src/${path}`, import.meta.url));

export default defineConfig({
  // The README example imports the package by name, as an app does.
  resolve: {
    alias: [
      {
        find: /^@statewalker\/webrun-views\/declarative$/,
        replacement: src("declarative/index.ts"),
      },
      { find: /^@statewalker\/webrun-views$/, replacement: src("index.ts") },
    ],
  },
  test: {
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
  },
});
