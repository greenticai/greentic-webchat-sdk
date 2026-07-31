# @greentic/webchat-sso — Part B SDK Implementation Plan

> Consumes the frozen Part-A verified-mint contract (shipped: msg-providers #311, start #476, TM #107).

**Goal:** A framework-agnostic, zero-runtime-dependency TypeScript SDK any third-party/custom webchat drops in to log a user into Greentic SSO (passkey at Tenant Manager) via a popup PKCE public-client flow, then bind that server-verified identity to the Greentic DirectLine chat session.

**Repo:** new `greentic-webchat-sdk` (sibling in workspace), npm package `@greentic/webchat-sso`, GitHub `greenticai/greentic-webchat-sdk`.

## Global constraints
- TypeScript strict (`no any`, `zod` NOT required — zero runtime deps in core; validation is hand-rolled/typed). ESM-first.
- Core has **zero runtime dependencies**. Build: `tsup` → ESM + CJS + IIFE(global `GreenticSso`) + `.d.ts`. React wrapper is a separate entry `@greentic/webchat-sso/react` (peerDep `react`), NOT bundled into core.
- Public client: PKCE S256, no client secret in browser. Tokens held in memory by default; `sessionStorage` opt-in.
- Security invariants: `state` (CSRF) + `nonce` (replay) generated with `crypto.getRandomValues`; popup `postMessage` accepted ONLY from the `redirect_uri` (integrator app) origin — where the callback page posts from, not the issuer; `redirect_uri` exact-match (integrator registers it via admin managed-SSO). No token logged.
- Conventional commits; NO AI co-author trailer. Node 20+, npm.

## The Greentic contract this SDK speaks (from Part A + research)
- Issuer (TM) OIDC: discovery `GET <issuer>/.well-known/openid-configuration`; `GET <issuer>/oauth/authorize` (code, PKCE S256); `POST <issuer>/oauth/token` (form or JSON) → `{access_token, id_token, refresh_token?, expires_in, token_type}` (ES256 JWTs); `GET <issuer>/oauth/logout` (end_session); `GET <issuer>/jwks.json`.
- Passkey happens inside TM's hosted `/login` during the authorize leg — the SDK never calls `navigator.credentials`.
- Chat mint (Part A): `POST <chatApiBase>/token` with `Authorization: Bearer <access_token>` → `{ token, expires_in }` (identity-bound DirectLine token). No bearer → anonymous. 401 on bad/unpinned bearer.
- Default issuer derivation from tenant: platform-subdomain `https://<tenant>.greentic-id.com`; custom-domain tenants pass `issuer` explicitly. `chatApiBase` default `<derived>/v1/messaging/webchat/<tenant>` — but always allow explicit override.

## File structure (repo root `greentic-webchat-sdk/`)
- `package.json` — name `@greentic/webchat-sso`, `type: module`, `exports` map: `"."` (core) + `"./react"`; `sideEffects:false`; scripts build/test/typecheck/lint.
- `tsup.config.ts` — entries `src/index.ts` (core, formats esm/cjs/iife, globalName `GreenticSso`) and `src/react/index.ts` (esm/cjs). `dts:true`.
- `tsconfig.json` — strict, `moduleResolution: bundler`, `lib: ["ES2022","DOM"]`.
- `vitest.config.ts` — jsdom environment (needs `window`, `crypto`, `postMessage`).
- `.github/workflows/ci.yml` — typecheck → lint → test → build.
- `src/pkce.ts` — `generateVerifier()`, `challengeFromVerifier(v)` (S256), `randomState()/randomNonce()` via `crypto.getRandomValues`/`subtle.digest`.
- `src/config.ts` — `GreenticSsoConfig` type + `resolveConfig()` (issuer/chatApiBase derivation + validation; throw on missing clientId/redirectUri/tenant).
- `src/session.ts` — `Session` type `{ accessToken, idToken, refreshToken?, expiresAt, identity }`; in-memory store + optional sessionStorage persistence; `isExpired()`; identity decode from id_token (base64url payload, NO signature verify in browser — trust is server-side at mint).
- `src/popup.ts` — `openAuthPopup(url, expectedOrigin)`: opens popup, awaits `postMessage {type:'greentic-sso', code, state}` from `expectedOrigin`, resolves `{code, state}` or rejects (closed/timeout/error). Mirrors admin `ssoPopup.ts` convention.
- `src/callback.ts` — `completeCallbackFromPopup()`: run on the redirect page; parse `?code&state` (or `#`), `postMessage` to `window.opener` with the configured origin, then `window.close()`. Also `handleRedirectResult()` for full-page fallback (parse + return, no popup).
- `src/oidc.ts` — `buildAuthorizeUrl(cfg, {challenge, state, nonce})`; `exchangeCode(cfg, {code, verifier})` → token set (fetch `POST <issuer>/oauth/token`); `endSessionUrl(cfg)`.
- `src/chat.ts` — `mintChatToken(cfg, accessToken)` → `{ token, expiresIn }` (fetch `POST <chatApiBase>/token` with bearer); typed error on 401.
- `src/client.ts` — `createGreenticSso(config)` returns the public client object (see API below); orchestrates pkce→popup→exchange→session, `getChatToken` caching/refresh, `onIdentity` subscribers, `logout`.
- `src/index.ts` — re-exports public surface + `completeCallbackFromPopup`.
- `src/react/index.ts` — `useGreenticSso(config)` hook: wraps a memoized client, exposes `{ identity, status, login, logout, getChatToken }`; `GreenticSsoProvider`/context optional.
- `examples/vanilla/` (index.html + main.ts + callback.html) and `examples/react/` — runnable drop-in demos.
- `README.md` — install, config, popup+callback wiring, redirect-URI registration note, security notes.

## Public API (freeze these signatures)
```ts
export interface GreenticSsoConfig {
  tenant: string;
  issuer?: string;                 // else derived from tenant
  clientId: string;
  redirectUri: string;             // exact-match registered
  chatApiBase?: string;            // else derived
  scope?: string;                  // default "openid profile email greentic.webchat"
  persist?: boolean;               // sessionStorage, default false
}
export interface Identity { sub: string; email?: string; name?: string; verified: boolean; }
export interface GreenticSsoClient {
  login(): Promise<Identity>;              // popup flow end-to-end
  logout(opts?: { endSession?: boolean }): Promise<void>;
  getSession(): Session | null;
  onIdentity(cb: (id: Identity | null) => void): () => void;  // returns unsubscribe
  getChatToken(): Promise<string>;         // identity-bound DirectLine token, cached+refreshed
  isAuthenticated(): boolean;
}
export function createGreenticSso(config: GreenticSsoConfig): GreenticSsoClient;
export function completeCallbackFromPopup(opts?: { allowedOrigin?: string }): void;
```

## Task breakdown (TDD, vitest; each ends green + committed)
1. **Scaffold + tooling** (controller-authored): package.json/tsup/tsconfig/vitest/CI + empty `src/index.ts`. Gate: `npm run build` + `npm test` (0 tests) + `npm run typecheck` all pass. Commit.
2. **pkce.ts** — tests: verifier length/charset; challenge is base64url(SHA-256(verifier)) matching a known RFC7636 test vector; state/nonce uniqueness+entropy.
3. **config.ts** — tests: issuer/chatApiBase derivation for platform-subdomain; explicit override wins; throws on missing clientId/redirectUri/tenant; default scope.
4. **oidc.ts** — tests: authorize URL has response_type=code, client_id, code_challenge, S256, state, nonce, redirect_uri, scope; exchangeCode posts correct body and parses token set (mock fetch); endSessionUrl shape.
5. **session.ts** — tests: identity decode from a crafted id_token payload (sub/email/name; verified from claim or presence); isExpired boundary; sessionStorage persist/restore when persist:true, memory-only otherwise.
6. **popup.ts + callback.ts** — tests (jsdom): popup resolves on postMessage from expected origin with matching state; REJECTS foreign origin; rejects on state mismatch; callback posts `{type:'greentic-sso',code,state}` to opener with configured origin.
7. **chat.ts** — tests: mintChatToken posts bearer to `<chatApiBase>/token`, returns token; 401 → typed `GreenticSsoError('unauthorized')`.
8. **client.ts** — tests: login() orchestration (mock pkce/popup/exchange) sets session + fires onIdentity; getChatToken caches until near expiry then re-mints; logout clears + fires onIdentity(null) + optional endSession; state-mismatch aborts.
9. **react/index.ts** — tests (@testing-library/react in jsdom, react as devDep): useGreenticSso exposes identity/status/login/logout/getChatToken; re-renders on identity change; stable client across renders.
10. **docs + examples** — README + vanilla + react runnable examples; a doc page for greentic-docs (separate follow-up, optional).
11. **Repo publish** — gh repo create greenticai/greentic-webchat-sdk (private), push, PR into main.

## Non-goals v1
Inline passkey (cross-origin WebAuthn); BFF; Vue/Svelte; full-page-redirect as the primary path (popup primary, `handleRedirectResult` provided as fallback only); actual npm publish (build+repo only — publishing is a separate release decision).
