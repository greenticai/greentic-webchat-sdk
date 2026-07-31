import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

/**
 * Vite config for the local, unpublished verification demo (see
 * `docs/reports/smoke-demo-report.md` / README "Verify end-to-end without
 * publishing"). Run via `npm run demo` / `npm run demo:build` — NOT part of
 * the published package (`package.json`'s `files: ["dist"]` excludes
 * everything here).
 *
 * This file lives in `demo/`, so `root` points at this same directory
 * (rather than the literal string "demo", which would resolve relative to
 * this file's own location and double-nest to `demo/demo`).
 */
const demoDir = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root: demoDir,
  resolve: {
    alias: {
      // The more specific "/webchat" and "/react" entry points must be
      // listed before the base package alias — alias matching also matches
      // `find + "/"` prefixes, so the base entry would otherwise shadow
      // these.
      "@greentic/sso/webchat": fileURLToPath(new URL("../dist/webchat/index.js", import.meta.url)),
      "@greentic/sso/react": fileURLToPath(new URL("../dist/react/index.js", import.meta.url)),
      // Exercises the SDK's real build output (dist/), not src/.
      "@greentic/sso": fileURLToPath(new URL("../dist/index.js", import.meta.url)),
    },
  },
  build: {
    outDir: fileURLToPath(new URL("dist-demo", import.meta.url)),
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("index.html", import.meta.url)),
        callback: fileURLToPath(new URL("callback.html", import.meta.url)),
      },
    },
  },
});
