import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    // `dist/` is the tsup build output; `demo/dist-demo/` is the demo app's
    // own Vite build output (neither is source we author).
    ignores: ["dist/**", "demo/dist-demo/**"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    // Node-executed scripts (smoke:pack, vite config) — not shipped in the
    // package, but still linted for cleanliness.
    files: ["scripts/**/*.mjs", "demo/vite.config.ts"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
);
