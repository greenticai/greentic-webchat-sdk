# R2 — Docs/examples/demo/smoke for `@greentic/sso` (docs slice)

Scope: docs, examples, demo, smoke-pack only, per `docs/refactor-general-sso.md`.
No core-logic changes — R1 (`1381654`) already shipped the code/tests/build.

## README.md — rewrite, general-first

- Intro reframed: general Greentic SSO SDK for any browser app; login →
  identity + `getAccessToken()` for calling any Greentic API. Three entries
  described up top: `@greentic/sso` (core), `@greentic/sso/webchat`
  (optional DirectLine binding), `@greentic/sso/react` (hook).
- Quick start (general): `createGreenticSso` + `getAccessToken()` example
  calling a Greentic API with a bearer token; callback page unchanged
  (`completeCallbackFromPopup`, still core).
- Config reference table: dropped `chatApiBase` row (not a core field
  anymore); added the `clientId` note (app's own registered public/PKCE
  client_id, registered per-tenant in Tenant Manager — not something you
  generate; `webchat-gui` is the platform's fixed webchat convention).
- New "Webchat / DirectLine" section: `createGreenticWebchatSso` from
  `@greentic/sso/webchat`, `getChatToken()`, notes on the auto-added
  `greentic.webchat` scope and that `chatApiBase` defaults to
  `<issuer>/v1/messaging/webchat/<tenant>` but usually needs to be set
  explicitly to the tenant's real mint endpoint.
- React section: `useGreenticSso` now documents `getAccessToken` (not
  `getChatToken`); explicit note that webchat React users build a
  `createGreenticWebchatSso` client outside the hook.
- Security notes / Non-goals / Verify end-to-end / Releasing sections kept
  and updated: package name, entry names, verify prereqs (webchat public
  client is the `webchat-gui` convention; register the exact `redirectUri`;
  set `oidc_issuer` on the tenant's webchat provider for the mint).
- Every `@greentic/webchat-sso` replaced with `@greentic/sso`; every
  `webchat-widget` clientId example replaced (`acme-web-app` for general
  examples, `webchat-gui` for the webchat example/demo).

## examples/ — reorganized

- `examples/vanilla/` renamed (via `git mv`) to `examples/general/`:
  `index.html` + `main.ts` (`createGreenticSso`, login/logout, then
  `getAccessToken()` logged to console — no chat token) + `callback.html`/
  `callback.ts` (`completeCallbackFromPopup` from `@greentic/sso`).
- New `examples/webchat/`: `index.html` + `main.ts`
  (`createGreenticWebchatSso` from `@greentic/sso/webchat`, `clientId:
  "webchat-gui"`, `getChatToken()`) + `callback.html`/`callback.ts` (same
  core `completeCallbackFromPopup` — the popup round trip isn't
  webchat-specific).
- `examples/react/App.tsx` updated to the general hook shape: imports
  `@greentic/sso/react`, uses `getAccessToken` (not `getChatToken`), with a
  doc-comment pointer to `examples/webchat/main.ts` for the vanilla-JS
  webchat-token equivalent (no `useGreenticWebchatSso` hook exists — a React
  app builds the webchat client outside the hook).
- `examples/README.md` rewritten to describe `general/`, `webchat/`,
  `react/` and their prerequisites.

## demo/ — switched to the webchat binding

- `demo/main.ts`: `createGreenticSso` → `createGreenticWebchatSso` (from
  `@greentic/sso/webchat`); config type `GreenticSsoConfig` →
  `GreenticWebchatSsoConfig`; client type `GreenticSsoClient` →
  `GreenticWebchatSsoClient`. Config panel + decoded-claims JWT view
  untouched — `getChatToken()` still drives the `verified: true` check.
- `demo/vite.config.ts`: three aliases now — `@greentic/sso/webchat` →
  `../dist/webchat/index.js`, `@greentic/sso/react` → `../dist/react/index.js`,
  `@greentic/sso` → `../dist/index.js` (more-specific subpaths listed first,
  same shadowing reason as before).
- `demo/index.html` / `demo/callback.html`: titles updated; `clientId`
  placeholder `webchat-widget` → `webchat-gui`.
- `demo/callback.ts`: import path only (`@greentic/sso`).

## scripts/smoke-pack.mjs — all 3 entries

- Checks `@greentic/sso` (`createGreenticSso`, `completeCallbackFromPopup`),
  `@greentic/sso/webchat` (`createGreenticWebchatSso`, `mintChatToken`, and
  — since `getChatToken` is a method on the client the factory returns, not
  a module-level export — constructs a client with a config-shape-only
  `createGreenticWebchatSso` call and asserts `.getChatToken`/
  `.getAccessToken` are functions on it), and `@greentic/sso/react`
  (`useGreenticSso`).
- Still installs `react@^18` alongside the tarball for the `/react` entry,
  unchanged temp-project/pack/install flow.

## Leftover-reference grep

Grepped the whole repo (excluding `node_modules`/`dist`) for
`@greentic/webchat-sso` and `webchat-widget`. All remaining hits are
intentional historical records, left untouched:

- `docs/plan.md`, `docs/scaffold-report.md`,
  `docs/reports/{r1-generalize,npm-release-setup,sdk-popup-chat}-report.md`
  — point-in-time implementation/scaffold reports that describe the
  package's state *as it was* when written (including R1's own report
  explicitly noting these docs/examples/demo/smoke updates as deferred to
  R2). Rewriting them would falsify the history they record.
- `docs/refactor-general-sso.md` — the refactor design doc itself; its
  title/body intentionally show the old→new rename (`@greentic/webchat-sso`
  → `@greentic/sso`) as the subject of the document, not a stale reference.
  (This file was untracked; added to this commit since the README now
  points to it.)

`package-lock.json` still had `"name": "@greentic/webchat-sso"` from before
the R1 rename — resynced by running `npm install` (no dependency version
changes, only the `name` fields at the top of the lockfile).

## Verify (all green, foreground)

- `npm install` — resynced `package-lock.json` name to `@greentic/sso`.
- `npm run build` — PASS, all 3 entries (`dist/index.*`,
  `dist/webchat/index.*`, `dist/react/index.*` incl. `.d.ts`/`.d.cts` +
  sourcemaps).
- `npm run demo:build` — PASS, Vite build resolves all 3 aliases to
  `dist/`, produces `dist-demo/{index,callback}.html` + assets.
- `npm run smoke:pack` — **PASS**, all 3 entries confirmed:
  `All expected exports present: createGreenticSso, completeCallbackFromPopup, webchat:createGreenticWebchatSso, webchat:mintChatToken, webchat:client.getChatToken, react:useGreenticSso`
- `npm pack --dry-run` — clean, 23 files, 117.9 kB packed / 539.7 kB
  unpacked: `LICENSE`, `README.md`, `package.json`, `dist/**` only (no
  `demo/`, `examples/`, `scripts/`, `docs/`).
- `npm run check` — **green**: typecheck PASS, lint PASS (0 `no-explicit-any`
  violations, strict mode), test PASS (11 files / 128 tests), build PASS.

## Files touched

- `README.md` (rewrite)
- `examples/general/{index.html,main.ts,callback.html,callback.ts}` (renamed
  from `examples/vanilla/`, content updated)
- `examples/webchat/{index.html,main.ts,callback.html,callback.ts}` (new)
- `examples/react/App.tsx` (updated)
- `examples/README.md` (rewrite)
- `demo/main.ts`, `demo/vite.config.ts`, `demo/index.html`,
  `demo/callback.html`, `demo/callback.ts` (updated)
- `scripts/smoke-pack.mjs` (updated, 3-entry assertions)
- `package-lock.json` (name resync only, via `npm install`)
- `docs/refactor-general-sso.md` (added — was untracked; README references it)
