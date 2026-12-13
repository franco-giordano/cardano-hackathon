import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

const config = {
  root,
  resolve: { alias: { "@": root } },
  esbuild: { jsx: "automatic" },
  test: {
    include: ["tests/**/*.test.mjs"],
    coverage: {
      all: true,
      include: ["{app,components,lib,scripts}/**/*.{ts,tsx,mts,mjs}"],
      exclude: ["**/*.test.*", "**/test-*", "**/database.types.ts"],
      ignoreEmptyLines: false,
    },
  },
};

export default config;
