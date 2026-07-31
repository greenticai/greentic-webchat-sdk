# SDK Part B — client orchestration (`createGreenticSso`) + public surface

## Scope

Final Part-B task: `src/client.ts` (`createGreenticSso`) orchestrating the already-reviewed
modules (`config`, `pkce`, `oidc`, `popup`, `session`, `chat`), plus wiring the public surface in
`src/index.ts`. Two small additions to existing modules were needed to support this:

- `src/session.ts` — extracted `decodeIdTokenPayload(idToken): Record<string, unknown>` (pure
  base64url-JWT-payload decode) out of `decodeIdentity`, which now calls it. `decodeIdentity`'s
  public behavior is unchanged (all its existing tests pass unmodified) — this only exposes the
  raw-claims read path so the client's nonce check can reuse it instead of re-parsing JWTs.
- `src/oidc.ts` — added `refreshTokens(cfg, refreshToken): Promise<TokenSet>`, POSTing
  `grant_type=refresh_token` + `refresh_token` + `client_id` to `<issuer>/oauth/token`; non-2xx →
  `GreenticSsoError("token_refresh_failed")`.

## `login()` flow

1. `resolveConfig(config)` once, at `createGreenticSso` construction (throws typed errors
   immediately on bad config — verified by an `index.test.ts` case).
2. Per-call PKCE/state/nonce (`generateCodeVerifier`, `codeChallengeFromVerifier`,
   `randomUrlToken` ×2) live only in the `login()` closure — nothing is persisted across the
   round trip, matching the popup model (opener page stays alive throughout).
3. `buildAuthorizeUrl(cfg, {...})` → `openAuthPopup(url, {...})`.

### `expectedOrigin` wiring (the critical detail)

```ts
const { code } = await openAuthPopup(authorizeUrl, {
  expectedOrigin: new URL(cfg.redirectUri).origin,   // integrator's own app origin
  expectedState: state,
});
```

This is the **integrator's redirect_uri origin**, not the issuer origin — the callback page
(`completeCallbackFromPopup`) is served from `redirectUri` and posts from there, so the popup
listener must expect messages from that origin. (Note: the prior Part-B report's closing notes
speculated this should come from "the resolved issuer origin" — that would have been wrong; this
task's brief corrected it explicitly, and the implementation + a dedicated test
(`"calls openAuthPopup with expectedOrigin === new URL(redirectUri).origin (NOT the issuer
origin)"`) lock the right value.)

4. `exchangeCode(cfg, {code, codeVerifier})` → `TokenSet`.

### Nonce replay defense

`decodeIdTokenPayload(tokens.idToken).nonce` is compared against the `nonce` generated in step 2.
Missing claim or mismatch → `GreenticSsoError("nonce_mismatch")`, thrown **before** any session is
established (`store.set`/`notify` never run). Three dedicated tests in `client.test.ts` extract
the real nonce from the URL passed to `openAuthPopup` (captured via the mock) and craft a matching
/ missing / wrong-nonce id_token to exercise all three paths deterministically without needing to
mock `crypto`.

5. On success: `sessionFromTokens(tokens, Date.now())` + `decodeIdentity(tokens.idToken)` →
   `store.set(session)` (respecting `cfg.persist` via the existing `SessionStore`) → clear the
   chat-token cache → `notify(identity)` to `onIdentity` subscribers → return `identity`.
6. Popup rejection (blocked/closed/timeout/oauth-error/state_mismatch) propagates unchanged — no
   `try/catch` swallowing it — and no session is established (test:
   `"propagates a GreenticSsoError when the popup rejects ... and establishes no session"`).

## `getChatToken()` caching / refresh

Two independent expiries are tracked:

- **Chat-token cache** (`{token, expiresAt}` from the last `mintChatToken` call): returned as-is
  while `expiresAt - now > 30_000ms` (comfortable margin). Checked **first**, before touching the
  OIDC session at all — a cache hit skips the session-expiry/refresh logic entirely.
- **OIDC session expiry** (`isExpired(session, now)`, only consulted on a cache miss): if expired
  and `session.tokens.refreshToken` is present, `refreshTokens(cfg, refreshToken)` is called, the
  refreshed `TokenSet` is turned into a new `Session` via `sessionFromTokens` and written back to
  the store, then minting proceeds with the new `accessToken`. If expired with no refresh token →
  `GreenticSsoError("session_expired")`, no mint attempted.
- No session at all → `GreenticSsoError("not_authenticated")`.

Tests cover: not_authenticated (no session), cache-hit (mint called once across two calls),
re-mint-past-margin (two mints, second token returned), session_expired-no-refresh (refresh/mint
both uncalled), and the full refresh-then-mint path (asserts `refreshTokens` called with the right
`refreshToken`, `mintChatToken` called with the *new* `accessToken`, and `getSession()` reflects
the refreshed tokens afterward).

## `logout(opts)`

Clears the `SessionStore`, resets the chat-token cache, fires `onIdentity(null)` — always, before
any navigation. When `opts.endSession` is true (and `window` exists): navigates via
`window.location.href = endSessionUrl(cfg, {idTokenHint: <session's id_token before clearing>,
postLogoutRedirectUri: cfg.redirectUri})`. Tests stub `window.location` (via
`Object.defineProperty`, restored in a `finally`) to capture the navigated-to URL and assert its
origin/path/query params; a second test asserts no navigation occurs without `endSession`.

## `onIdentity` / `getSession` / `isAuthenticated`

Plain `Set<(id: Identity | null) => void>` with `add`/`delete` unsubscribe closure.
`isAuthenticated()` = `store.get() !== null && !isExpired(session, Date.now())` — a dedicated test
advances fake timers past `expiresAt` and confirms it flips to `false` post-login.

## `src/index.ts` public surface

```ts
export { createGreenticSso } from "./client.js";
export type { GreenticSsoClient } from "./client.js";
export { completeCallbackFromPopup } from "./callback.js";
export { GreenticSsoError } from "./errors.js";
export type { GreenticSsoConfig } from "./config.js";
export type { Identity, Session } from "./types.js";
```

The old placeholder `VERSION` export (and its `index.test.ts`) is gone — it wasn't part of the
frozen public API and this task's brief specifies the exact export list above. `index.test.ts` now
smoke-tests every export (`GreenticSsoError` usable as a class, `completeCallbackFromPopup` is a
function, `createGreenticSso` returns an object with the full `GreenticSsoClient` method surface
and correctly throws `resolveConfig`'s typed errors on bad config).

## Gate results

```
npm run check   # typecheck && lint && test && build
```

All green, run in the foreground:

- `typecheck` — clean (`tsc --noEmit`).
- `lint` — clean (`eslint .`; `@typescript-eslint/no-explicit-any` at `error` — zero `any` in
  `client.ts`/`client.test.ts`/the session/oidc/index changes; `unknown` + type guards throughout).
- `test` — **9 test files, 109 tests, all passing** (up from 8 files / 85 tests before this task:
  +1 new file `client.test.ts` (18 tests), +3 in `oidc.test.ts` (`refreshTokens`), +2 in
  `session.test.ts` (`decodeIdTokenPayload`), `index.test.ts` rewritten from 1 placeholder test to
  4 real ones).
- `build` — `tsup` succeeds (ESM/CJS/IIFE + `.d.ts`, `index` and `react/index` entries).

## Concerns / follow-ups for later tasks

- `getChatToken`'s refresh path does not `notify()` subscribers after a silent token refresh —
  intentional (the `Identity` itself doesn't change on refresh, only the underlying tokens), but
  worth confirming against the `react/index.ts` hook's re-render expectations when that task
  starts, in case it wants to re-render on *any* session mutation, not just identity changes.
- `logout({endSession: true})` fires `onIdentity(null)` and clears the session **before**
  navigating — by design (the local app state should reflect "logged out" immediately even though
  the page is about to unload), but flagging in case a reviewer expects the reverse order.
- `popup.ts`'s upstream OAuth `error` string can still surface as an arbitrary `GreenticSsoError`
  code via `login()`'s propagation (unchanged from the prior report's note) — `client.ts` doesn't
  attempt to normalize it into one of the SDK's own fixed codes.
