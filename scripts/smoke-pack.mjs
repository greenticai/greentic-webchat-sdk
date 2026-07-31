#!/usr/bin/env node
/**
 * smoke:pack — proves the *published-shaped* tarball (exactly what
 * `npm pack` / `npm publish` would ship, per `package.json`'s
 * `files: ["dist"]`) is actually consumable: builds it, packs it, installs
 * it fresh into an empty project, and confirms the public entry points
 * resolve and expose their documented exports. This lets us verify the
 * package end-to-end without publishing anything to npm.
 *
 * Not part of the published package itself (`files: ["dist"]` excludes
 * `scripts/`).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** @type {(command: string, args: string[], options?: import("node:child_process").ExecFileSyncOptions) => string} */
function run(command, args, options = {}) {
  return execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    ...options,
  });
}

function log(message) {
  process.stdout.write(`${message}\n`);
}

/** @type {string | undefined} */
let tarballPath;
/** @type {string | undefined} */
let tempDir;

try {
  log("[smoke:pack] Building the package (npm run build)...");
  run("npm", ["run", "build"], { cwd: repoRoot, stdio: "inherit" });

  log("[smoke:pack] Packing the published-shaped tarball (npm pack --json)...");
  // `--ignore-scripts`: we already built explicitly above. Without this,
  // npm's "prepare" lifecycle hook re-runs `npm run build` during `npm
  // pack` and its stdout interleaves with (and corrupts) the `--json`
  // output we need to parse below.
  const packOutput = run("npm", ["pack", "--json", "--ignore-scripts"], { cwd: repoRoot });
  const packResult = JSON.parse(packOutput);
  const entry = Array.isArray(packResult) ? packResult[0] : undefined;
  if (!entry || typeof entry.filename !== "string") {
    throw new Error("npm pack --json did not report a tarball filename");
  }
  tarballPath = resolve(repoRoot, entry.filename);
  if (!existsSync(tarballPath)) {
    throw new Error(`npm pack reported ${entry.filename} but it does not exist at ${tarballPath}`);
  }
  log(`[smoke:pack] Packed ${entry.filename} (${entry.size ?? "?"} bytes)`);

  tempDir = mkdtempSync(join(tmpdir(), "greentic-sso-smoke-"));
  log(`[smoke:pack] Installing into a fresh project at ${tempDir}...`);

  run("npm", ["init", "-y"], { cwd: tempDir });
  // `react` is only an optional peer dependency, but the `/react` entry
  // point imports it unconditionally at the top of the module — install it
  // alongside the tarball so that sub-path actually resolves end to end.
  run("npm", ["install", tarballPath, "react@^18"], { cwd: tempDir });

  log("[smoke:pack] Verifying the installed package's public surface (all three entries)...");
  // `.mjs` forces ESM for this checker regardless of the consumer
  // project's own package.json "type" (left as `npm init -y` produced it).
  const checkScript = join(tempDir, "check.mjs");
  writeFileSync(
    checkScript,
    [
      'const core = await import("@greentic/sso");',
      'const webchat = await import("@greentic/sso/webchat");',
      'const react = await import("@greentic/sso/react");',
      "",
      "const missing = [];",
      'if (typeof core.createGreenticSso !== "function") missing.push("createGreenticSso");',
      'if (typeof core.completeCallbackFromPopup !== "function") missing.push("completeCallbackFromPopup");',
      'if (typeof webchat.createGreenticWebchatSso !== "function") missing.push("webchat:createGreenticWebchatSso");',
      'if (typeof webchat.mintChatToken !== "function") missing.push("webchat:mintChatToken");',
      'if (typeof react.useGreenticSso !== "function") missing.push("react:useGreenticSso");',
      "",
      "// `getChatToken` is not a module-level export — it's a method on the",
      "// client `createGreenticWebchatSso` returns. Construct one (config",
      "// validation only, no network call) and confirm it's actually there.",
      "if (typeof webchat.createGreenticWebchatSso === \"function\") {",
      "  const webchatClient = webchat.createGreenticWebchatSso({",
      '    tenant: "smoke-test",',
      '    clientId: "smoke-test-client",',
      '    redirectUri: "https://smoke-test.example/callback.html",',
      "  });",
      '  if (typeof webchatClient.getChatToken !== "function") missing.push("webchat:client.getChatToken");',
      '  if (typeof webchatClient.getAccessToken !== "function") missing.push("webchat:client.getAccessToken");',
      "}",
      "",
      "if (missing.length > 0) {",
      '  console.error("MISSING EXPORTS: " + missing.join(", "));',
      "  process.exit(1);",
      "}",
      'console.log(',
      '  "All expected exports present: createGreenticSso, completeCallbackFromPopup, " +',
      '    "webchat:createGreenticWebchatSso, webchat:mintChatToken, webchat:client.getChatToken, " +',
      '    "react:useGreenticSso",',
      ");",
      "",
    ].join("\n"),
  );
  run("node", [checkScript], { cwd: tempDir, stdio: "inherit" });

  log("[smoke:pack] PASS — the published-shaped tarball installs and exposes its public API.");
} catch (err) {
  log(`[smoke:pack] FAIL — ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  if (tarballPath && existsSync(tarballPath)) {
    rmSync(tarballPath, { force: true });
  }
  if (tempDir && existsSync(tempDir)) {
    rmSync(tempDir, { recursive: true, force: true });
  }
}
