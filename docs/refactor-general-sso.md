# Refactor: `@greentic/webchat-sso` → general `@greentic/sso`

Goal: the login/identity/session core is generic OIDC — make it a general Greentic SSO SDK usable by ANY browser app/surface, with the DirectLine chat binding as an OPTIONAL webchat extension. No rewrite — split + rename + add `getAccessToken`.

## Package
- Name: `@greentic/webchat-sso` → **`@greentic/sso`**.
- Three published entries (tsup + package.json `exports`):
  - `.` — general SSO core (esm+cjs+iife globalName `GreenticSso`, zero runtime deps).
  - `./webchat` — DirectLine chat-token binding (esm+cjs).
  - `./react` — general React hook (esm+cjs, react peer external).

## Core (`.`) public API
```ts
createGreenticSso(config): GreenticSsoClient
completeCallbackFromPopup(opts?)
GreenticSsoError
// types: GreenticSsoConfig, Identity, Session, TokenSet, GreenticSsoClient

interface GreenticSsoConfig {
  tenant: string;            // used to derive issuer (and webchat chatApiBase)
  issuer?: string;           // default https://<tenant>.greentic-id.com
  clientId: string;          // the app's OWN registered public (PKCE) client_id — NOT a fixed webchat-gui
  redirectUri: string;       // exact-match registered
  scope?: string;            // default "openid profile email"  (NO greentic.webchat in core)
  persist?: boolean;         // default false
}
interface GreenticSsoClient {
  login(): Promise<Identity>;
  logout(opts?: { endSession?: boolean }): Promise<void>;
  getSession(): Session | null;
  onIdentity(cb: (id: Identity | null) => void): () => void;
  getAccessToken(): Promise<string>;   // NEW — valid bearer for ANY Greentic API; refreshes if expired (else session_expired); not_authenticated if none
  getIdToken(): string;                // NEW — current id_token; throws not_authenticated if none
  isAuthenticated(): boolean;
}
```
- `chatApiBase` and `getChatToken` are REMOVED from the core config/client.
- The refresh logic currently living inside `getChatToken` moves into `getAccessToken()` (return a live access token, refreshing via `refreshTokens` when expired + refresh_token present).

## Webchat entry (`./webchat`)
```ts
// low-level
mintChatToken(chatApiBase: string, accessToken: string): Promise<{ token: string; expiresIn: number }>  // (existing chat.ts, moved here)
// ergonomic composition
createGreenticWebchatSso(
  config: GreenticSsoConfig & { chatApiBase?: string }
): GreenticSsoClient & { getChatToken(): Promise<string> }
```
- `createGreenticWebchatSso`: builds a core client via `createGreenticSso`, ensures scope includes `greentic.webchat` (append if absent), derives `chatApiBase` (default `<resolved issuer>/v1/messaging/webchat/<tenant>`), and adds a cached/refresh-aware `getChatToken()` that calls `client.getAccessToken()` then `mintChatToken(...)`. Keep the existing chat-token caching (30s margin) here.

## React entry (`./react`)
`useGreenticSso(config: GreenticSsoConfig)` → `{ identity, status, error, isAuthenticated, login, logout, getAccessToken }` (general — drop `getChatToken` from the general hook; webchat React users use `createGreenticWebchatSso` + the returned `getChatToken`, or call it outside the hook).

## File moves
- Keep: `pkce.ts, oidc.ts, session.ts, popup.ts, callback.ts, errors.ts, types.ts, config.ts, client.ts, react/index.ts`.
- `config.ts`: drop `chatApiBase` from `GreenticSsoConfig`/`resolveConfig`; default scope `"openid profile email"`.
- `client.ts`: remove `getChatToken`; add `getAccessToken()`/`getIdToken()`; move refresh logic into `getAccessToken`.
- Move `src/chat.ts` → `src/webchat/chat.ts`; add `src/webchat/index.ts` (mintChatToken + createGreenticWebchatSso). Chat-token caching lives in the webchat client wrapper.
- `src/index.ts`: export the general core surface only (no getChatToken).

## Tests
- Move chat tests → `src/webchat/*.test.ts`; add tests for `createGreenticWebchatSso` (composes, adds greentic.webchat scope, getChatToken caches/refreshes, not_authenticated).
- Add `getAccessToken`/`getIdToken` tests in client (refresh path, session_expired, not_authenticated).
- Update react hook test (getAccessToken instead of getChatToken).
- Update `src/index.test.ts` / an exports test: `.` exposes createGreenticSso/completeCallbackFromPopup (NOT getChatToken); `./webchat` exposes getChatToken/createGreenticWebchatSso; `./react` exposes useGreenticSso.
- All existing security tests (pkce vector, popup origin/state/nonce, oidc, session) unchanged.

## Build/release/docs
- package.json: name `@greentic/sso`, description general, keywords (sso/oidc/pkce/passkey/auth + webchat), `exports` for `.`/`./webchat`/`./react`, main/module/types → core.
- tsup: three entries as above.
- `scripts/smoke-pack.mjs`: assert all three entries resolve from the tarball.
- README: rewrite general-first (SSO for any app: login → getAccessToken), with a dedicated "Webchat / DirectLine" section for `@greentic/sso/webchat`. Config examples use the app's own `clientId` (note `webchat-gui` is the webchat convention, registered per-tenant — not a value you generate). Keep "Verify end-to-end" + Releasing sections.
- Examples: `examples/general/` (login + getAccessToken) + keep `examples/webchat/` (getChatToken). Demo stays functional (webchat verification demo under the webchat framing; optionally a general-login toggle).
- Repo rename `greenticai/greentic-webchat-sdk` → `greentic-sso-sdk` handled separately after merge.

## Slices
- **R1 (code):** package rename, config/client/index restructure + getAccessToken/getIdToken, webchat entry, tsup/exports, all tests, `npm run check` green, `npm pack` clean incl. new entries.
- **R2 (docs/dx):** README rewrite, examples split, demo, smoke-pack (3 entries), release config sanity.
