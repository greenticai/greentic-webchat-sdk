import { defineConfig } from "tsup";

// Three separate build configs: core ships ESM+CJS+IIFE (global `GreenticSso`)
// for drop-in <script> usage; the webchat entry (DirectLine chat-token
// binding) ships ESM+CJS only and stays zero-runtime-dependency like the
// core; the React wrapper ships ESM+CJS only and externalizes `react` (peer
// dependency, not bundled).
export default defineConfig([
  {
    entry: { index: "src/index.ts" },
    format: ["esm", "cjs", "iife"],
    globalName: "GreenticSso",
    dts: true,
    clean: true,
    sourcemap: true,
    treeshake: true,
  },
  {
    entry: { "webchat/index": "src/webchat/index.ts" },
    format: ["esm", "cjs"],
    dts: true,
    clean: false,
    sourcemap: true,
    treeshake: true,
  },
  {
    entry: { "react/index": "src/react/index.ts" },
    format: ["esm", "cjs"],
    external: ["react"],
    dts: true,
    clean: false,
    sourcemap: true,
    treeshake: true,
  },
]);
