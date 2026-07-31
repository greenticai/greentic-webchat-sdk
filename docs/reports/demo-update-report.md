# Demo update — generalize to SSO + login diagnostics

Scope: `demo/` only (excluded from the published package via `package.json`'s `files: ["dist"]` — confirmed with `npm pack --dry-run`, see Verify below). No `src/` changes.

## 1. Generalized the demo

- `demo/index.html`: title/header copy reworded to "log in, inspect tokens, and optionally mint a webchat chat token" — dropped the DirectLine-only framing. Still uses `createGreenticWebchatSso` (per the brief) since that client exposes both the general surface (`getAccessToken`/`getIdToken`) and the webchat-optional `getChatToken`.
- Page now has, in order: config panel (unchanged, still localStorage-persisted) → Sign in/Sign out buttons → **Debug log** panel (new) → **Identity** section (unchanged) → **"SSO token claims (general)"** section (new) with a **Get access token** button → **"Webchat DirectLine token claims (optional)"** section (existing **Get chat token** button, moved/relabeled).
- **Get access token** (`demo/main.ts`): calls `client.getAccessToken()` and `client.getIdToken()`, decodes both JWT payloads (no verification — client-side, matches the existing chat-token decode pattern), and renders each as pretty JSON plus a `sub`/`email`/`iss`/`aud`/`exp` (as a locale date) readout. Copy in the section explicitly frames this as "the general path — any app calls `getAccessToken()`... Not webchat-specific."
- **Get chat token** kept working unchanged (still mints via `getChatToken()`, decodes, renders with the `verified` green/red readout) — now under a heading that calls it out as "optional".

## 2. Diagnostics for `popup_closed`

- **Debug log panel** (`<pre id="debug-log">`, append-only, timestamped, with a Clear log button) in `demo/main.ts`:
  - On **Sign in** click: logs the resolved `issuer` (mirroring `resolveConfig`'s tenant-derived default, since the demo doesn't import SDK internals), `clientId`, `redirectUri`, and a line noting the popup opens to `<issuer>/oauth/authorize` with the query params the SDK builds (`response_type`, `client_id`, `redirect_uri`, `scope`, PKCE `code_challenge`/`code_challenge_method`/`state`/`nonce`) — the PKCE values are generated fresh per `login()` call inside the SDK (not accessible from outside), so the log says to check the popup's Network tab for the exact request rather than fabricating placeholder values.
  - A demo-side `window.addEventListener("message", ...)`, registered once at load (independent of the SDK's own listener in `src/popup.ts`'s `openAuthPopup` — never calls `stopPropagation`/`preventDefault`, never resolves/rejects anything, purely observes). Logs every message's `event.origin`, `event.data?.type`, and whether `origin === new URL(redirectUri).origin`. This is the key `popup_closed` diagnostic: if the popup posts a message but from the wrong origin, or with an unexpected shape, `openAuthPopup` silently ignores it and the login eventually fails with `popup_closed` when the user (or the app) closes the popup — this log line makes that visible instead of it looking like "nothing happened".
  - On login failure: logs `GreenticSsoError.code` + `message` when the error is a `GreenticSsoError`; for `code === "popup_closed"` specifically, appends the hint line from the brief verbatim (verify the popup reached the redirectUri origin, that `completeCallbackFromPopup` ran there, and that the redirectUri is registered byte-identical).

- **`demo/callback.ts`**: now parses `code`/`state`/`error`/`error_description` off `location.search` (falling back to `location.hash`) itself, BEFORE deciding what to do — using its own local parser (the SDK's equivalent, `parseCallbackParams`, is an internal of `src/callback.ts` and is not part of the public `@greentic/sso` export surface, so it can't be imported without touching `src/`). Always `console.log`s the parsed params + `hasOpener` so the popup's own DevTools console shows them.
  - If `error` is present, or there is no `window.opener` (page opened directly rather than as a popup): does **not** call `completeCallbackFromPopup()` / auto-close. Instead renders the parsed `code`/`state`/`error`/`error_description`/`hasOpener` as JSON on the page, with a manual "Close" button (`demo/callback.html` gained a hidden `#callback-details` block for this).
  - Otherwise (normal case: opener present, no `error`): calls `completeCallbackFromPopup()` unchanged — no behavior change to the SDK call itself.

## Verify (foreground, from the worktree)

- `npm run build` — pass (tsup builds `dist/index.*`, `dist/webchat/*`, `dist/react/*`).
- `npm run demo:build` — pass (`vite build --config demo/vite.config.ts`, against the `dist/` aliases): `dist-demo/{index,callback}.html` + JS chunks emitted, no errors.
- `npx eslint demo/` — clean (no output), confirming the new demo code satisfies `@typescript-eslint/no-explicit-any: error` (all decoded JWT payloads typed `Record<string, unknown>`, narrowed via `typeof` checks — no `any` anywhere).
- `npm run check` (`typecheck && lint && test && build`) — all green: `tsc --noEmit` clean, `eslint .` clean, 128/128 tests pass (11 files), `tsup` build succeeds. (`demo/` is not in `tsconfig.json`'s `include`, so `tsc --noEmit` doesn't type-check it directly, but `demo:build` above exercises it through Vite's own esbuild/TS transform, and `eslint demo/` type-aware-lints it via `typescript-eslint`.)
- `npm pack --dry-run` — clean: tarball contains only `LICENSE`, `README.md`, `dist/**`, `package.json` (23 files, 117.9 kB) — no `demo/` files, confirming the demo change carries zero publish-surface impact.

## Files touched

- `demo/index.html`
- `demo/main.ts`
- `demo/callback.html`
- `demo/callback.ts`

`demo/vite.config.ts` was read but not modified — no config change was needed.
