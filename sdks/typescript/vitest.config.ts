import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // Type-level tests (`*.test-d.ts`) assert compile-time contracts such as the
    // read-only public reactive views. `vitest run` runs them alongside the
    // runtime suite. A dedicated tsconfig includes the `*.test-d.ts` files (the
    // build/`check` tsconfig excludes them so they are never emitted to `dist`).
    typecheck: {
      enabled: true,
      tsconfig: "./tsconfig.typecheck.json",
      include: ["src/**/*.test-d.ts"],
    },
  },
});
