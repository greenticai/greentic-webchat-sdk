# R1 — Generalize `@greentic/webchat-sso` to `@greentic/sso` (code slice)

Scope: code + tests + build + entry points only, per `docs/refactor-general-sso.md`.
Docs/README/examples/demo intentionally left stale — R2.

## Package

- `package.json` `name`: `@greentic/webchat-sso` → `@greentic/sso`.
- `description`: reworded to general SSO (login/identity/session/access-tokens for any app) + optional webchat binding.
- `keywords`: added `auth`; kept `webchat` (still relevant to the optional entry).
- `exports`: added `./webchat` map (`dist/webchat/index.{js,cjs,d.ts,d.cts}`) alongside existing `.` and `./react`.
- `main`/`module`/`types` unchanged — still point at core `dist/index.*`.
- Version stays `0.1.0`.

## API — before / after

### Core (`.`)

| Before | After |
|---|---|
| `GreenticSsoConfig` had `chatApiBase?` | removed |
| default `scope` = `"openid profile email greentic.webchat"` | default `scope` = `"openid profile email"` |
| `GreenticSsoClient.getChatToken(): Promise<string>` | **removed** from core |
| — | `GreenticSsoClient.getAccessToken(): Promise<string>` — refreshes via `refreshTokens` when session expired + `refresh_token` present; throws `session_expired` (expired, no refresh_token) or `not_authenticated` (no session) |
| — | `GreenticSsoClient.getIdToken(): string` — throws `not_authenticated` when no session |

`src/index.ts` exports: `createGreenticSso`, `completeCallbackFromPopup`, `GreenticSsoError`, types `GreenticSsoConfig`/`Identity`/`Session`/`TokenSet`/`GreenticSsoClient`. No `getChatToken` anywhere in the core surface (verified in `dist/index.d.ts` and `src/index.test.ts`).

### Webchat (`./webchat`, new)

- `mintChatToken(chatApiBase: string, accessToken: string): Promise<ChatToken>` — moved from `src/chat.ts`; signature changed from `(cfg: ResolvedConfig, accessToken)` to `(chatApiBase: string, accessToken)` since `ResolvedConfig` no longer carries `chatApiBase`.
- `createGreenticWebchatSso(config: GreenticSsoConfig & { chatApiBase?: string }): GreenticSsoClient & { getChatToken(): Promise<string> }` (new):
  - builds a core client via `createGreenticSso`
  - appends `greentic.webchat` to `scope` if absent (idempotent — no duplicate if already present)
  - derives `chatApiBase` from the resolved issuer/tenant (`<issuer>/v1/messaging/webchat/<tenant>`) unless given explicitly
  - `getChatToken()` calls `client.getAccessToken()` then `mintChatToken(...)`, cached with the existing 30s-margin re-mint behavior
  - invalidates the chat-token cache on every `onIdentity` transition (login and logout), matching the old core behavior of clearing the cache on session change

### React (`./react`)

- `useGreenticSso` return shape: `getChatToken` → `getAccessToken` (pass-through to `client.getAccessToken()`). Everything else (`identity`, `status`, `error`, `isAuthenticated`, `login`, `logout`) unchanged.

## File moves

- `src/chat.ts` → `src/webchat/chat.ts` (signature updated: `mintChatToken(chatApiBase, accessToken)`).
- `src/chat.test.ts` → `src/webchat/chat.test.ts` (updated to pass a bare `chatApiBase` string instead of a `ResolvedConfig`).
- New: `src/webchat/index.ts` (`mintChatToken` re-export + `createGreenticWebchatSso`).
- New: `src/webchat/index.test.ts` (composition, scope-append incl. idempotency, chatApiBase derivation/override, `getChatToken` cache/re-mint/identity-invalidation, `not_authenticated` propagation).
- Kept in place, edited: `config.ts`, `client.ts`, `index.ts`, `react/index.ts` (+ their `*.test.ts`), `oidc.test.ts` (scope assertion only).
- Unchanged: `pkce.ts`, `oidc.ts`, `session.ts`, `popup.ts`, `callback.ts`, `errors.ts` (docstring only), `types.ts`, and their tests.

## Build

`tsup.config.ts`: three entries —
- `.` : esm + cjs + iife (`globalName: GreenticSso`), zero runtime deps
- `./webchat` : esm + cjs, zero runtime deps
- `./react` : esm + cjs, `react` external (peer)

`npm run build` output confirmed: `dist/index.{js,cjs,global.js,d.ts,d.cts}`, `dist/webchat/index.{js,cjs,d.ts,d.cts}`, `dist/react/index.{js,cjs,d.ts,d.cts}` (+ sourcemaps). `dist/index.d.ts` exports do **not** include `getChatToken`; `dist/webchat/index.d.ts` exports `mintChatToken` + `createGreenticWebchatSso`.

## Tests

- 11 test files, **128 tests, all passing**.
- New/changed test coverage: `client.test.ts` `getAccessToken` (not_authenticated / no-refresh-needed / session_expired / refresh-then-return) and `getIdToken` (not_authenticated / returns current id_token); `webchat/index.test.ts` (8 tests: composition, default+custom scope append, idempotent append, chatApiBase derive/override, not_authenticated propagation, cache-hit, cache-expiry re-mint, identity-invalidation); `react/index.test.tsx` updated to `getAccessToken`; `index.test.ts` asserts core client has no `getChatToken`; `config.test.ts`/`oidc.test.ts` updated for the new default scope and dropped `chatApiBase`.
- All prior security-relevant tests (PKCE vector, popup origin/state/nonce, OIDC exchange/refresh/logout, session store) unchanged and green.

## Gates

- `npm run typecheck` — PASS
- `npm run lint` — PASS (zero `no-explicit-any` violations)
- `npm run test` — PASS (11 files / 128 tests)
- `npm run build` — PASS (all 3 entries + all `.d.ts`/`.d.cts` present)
- `npm pack --dry-run` — PASS, 23 files: `LICENSE`, `README.md`, `package.json`, `dist/**` only (no `src/`, tests, examples, demo, or docs). Tarball `greentic-sso-0.1.0.tgz`, 117.0 kB packed / 536.5 kB unpacked.

## Out of scope (deferred to R2)

- README (still describes the old webchat-only framing / `@greentic/webchat-sso`).
- `examples/`, `demo/` still import `@greentic/webchat-sso` — unaffected by `npm run check` (not in `tsconfig.json` `include`, not type-checked; ESLint here is not type-aware / has no `import/no-unresolved`, so it does not fail on the stale package name either).
- `scripts/smoke-pack.mjs` still checks the old package name / only 2 entries — separate npm script (`smoke:pack`), not part of `npm run check`.
