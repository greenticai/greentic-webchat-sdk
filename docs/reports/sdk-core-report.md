# SDK core report — pkce / config / oidc / session (Part B, Tasks 2-5)

Date: 2026-07-31
Scope: pure-logic core modules only. No orchestration, popup/DOM, or
`src/index.ts` public-surface wiring — those remain later tasks per
`docs/plan.md`.

## Modules implemented

- `src/errors.ts` — `GreenticSsoError extends Error` with a stable `code: string`
  (e.g. `missing_tenant`, `token_exchange_failed`, `invalid_id_token`,
  `invalid_verifier_length`), used by every module below.
- `src/internal/base64url.ts` — shared, non-exported base64url encode/decode
  helpers (RFC 4648 §5) used by `pkce.ts` (encode) and `session.ts` (decode).
  Avoids duplicating the btoa/atob dance in two places.
- `src/types.ts` — shared `TokenSet`, `Identity`, `Session` interfaces.
  Kept out of `session.ts` deliberately so `oidc.ts` can import the `TokenSet`
  type without a module cycle (`oidc.ts` needs the shape; `session.ts` owns
  the identity-decoding *logic* that produces a `Session`).
- `src/pkce.ts` — `generateCodeVerifier(length?)`, `codeChallengeFromVerifier(verifier)`,
  `randomUrlToken(byteLen?)`. Verifier charset is the RFC 7636 §4.1 unreserved
  set; length defaults to 64, bounded to [43,128] (throws `invalid_verifier_length`
  outside that range). Challenge is `base64url(SHA-256(verifier))` via
  `crypto.subtle.digest`. `randomUrlToken` defaults to 16 random bytes
  (`crypto.getRandomValues`), base64url-encoded, used for both `state` and `nonce`.
- `src/config.ts` — `GreenticSsoConfig`, `ResolvedConfig`, `resolveConfig()`.
  Derives `issuer` from `tenant` (`https://<tenant>.greentic-id.com`) and
  `chatApiBase` from the (possibly-derived) issuer + tenant, unless explicitly
  overridden. Defaults `scope` to `"openid profile email greentic.webchat"`
  and `persist` to `false`. Throws `GreenticSsoError` with code
  `missing_<field>` (`missing_tenant` / `missing_clientId` / `missing_redirectUri`)
  for empty/whitespace-only required fields.
- `src/oidc.ts` — `buildAuthorizeUrl`, `exchangeCode`, `endSessionUrl`.
  `exchangeCode` POSTs `application/x-www-form-urlencoded` to
  `<issuer>/oauth/token` and hand-validates+maps the snake_case wire response
  (`access_token`/`id_token`/`refresh_token?`/`expires_in`/`token_type`) into
  the camelCase `TokenSet`. Non-2xx or a malformed body both throw
  `GreenticSsoError('token_exchange_failed')`.
- `src/session.ts` — `decodeIdentity`, `sessionFromTokens`, `isExpired`,
  `SessionStore`. `decodeIdentity` base64url-decodes *only* the JWT payload
  segment (no signature check — trust is server-side at mint, per the Part A
  contract) and maps `sub`/`email`/`name`; `verified` prefers an explicit
  `verified` claim, falls back to `email_verified`, defaults to `false`.
  `isExpired(session, nowMs, skewMs?)` treats `nowMs >= expiresAt - skewMs`
  as expired (inclusive boundary). `SessionStore` is memory-backed by default;
  with `persist: true` it also mirrors to `sessionStorage`, feature-detected
  and guarded (try/catch around access, read, write, and remove) so it never
  throws in non-browser/test/quota-exceeded contexts, and validates the
  round-tripped JSON shape (`isSession`/`isTokenSet`/`isIdentity` type guards)
  instead of trusting a raw cast.

## Key decisions / deviations from `docs/plan.md`'s rough sketch

The task brief handed down explicit signatures that differ in naming from
`docs/plan.md`'s task-breakdown prose (which predates this implementation
pass); the explicit brief signatures were treated as authoritative:

- `generateCodeVerifier`/`codeChallengeFromVerifier`/`randomUrlToken` (brief)
  vs. `generateVerifier`/`challengeFromVerifier`/`randomState`+`randomNonce`
  (plan prose) — implemented the brief's names; one `randomUrlToken` covers
  both `state` and `nonce` since they're identical in shape (random URL-safe
  token), avoiding two near-duplicate functions.
- `Session { tokens: TokenSet; identity: Identity; expiresAt: number }` (brief)
  vs. plan's flattened `{ accessToken, idToken, refreshToken?, expiresAt, identity }`
  — implemented the brief's nested shape; `TokenSet` itself is camelCase
  (`accessToken`/`idToken`/`refreshToken?`/`expiresIn`/`tokenType`) rather than
  mirroring the wire's snake_case, matching the plan's own camelCase
  convention for the `Session` type it sketched.
- `TokenSet`/`Identity`/`Session` live in `src/types.ts` rather than being
  declared directly in `session.ts`/inline in `oidc.ts`, per the plan's own
  "put shared types in `src/types.ts` if cleaner" escape hatch — this avoids
  a real or apparent circular import between `oidc.ts` and `session.ts`.
  `session.ts` re-exports all three so `import { TokenSet, Identity, Session } from "./session.js"` still works for later tasks (client.ts, chat.ts) per the brief's module list.

## RFC 7636 Appendix B vector result

```
verifier:  dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
challenge: E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM   (expected, matched)
```

Covered by `src/pkce.test.ts` → `codeChallengeFromVerifier > matches the RFC 7636 Appendix B test vector`.

## Gate results (all foreground)

```
$ npm run test         → vitest run          PASS — 5 files, 50 tests
$ npm run typecheck    → tsc --noEmit        PASS (0 errors)
$ npm run lint         → eslint .            PASS (0 problems, 0 `any`)
$ npm run build        → tsup                PASS (dist/ unchanged shape —
                                               src/index.ts intentionally
                                               untouched this task)
$ npm run check                              PASS end-to-end
```

## Notable implementation detail

`session.test.ts` needed to hand-craft an unsigned JWT for `decodeIdentity`
tests. Rather than pull in `@types/node`/`Buffer` (repo has zero runtime deps
and no Node types installed), the test builds the base64url payload with the
same browser built-ins (`TextEncoder` + `btoa`) the SDK itself uses — keeping
the test suite dependency-free and consistent with the "browser built-ins
only" constraint.

## Not done (by design — later tasks per plan.md)

`popup.ts`, `callback.ts`, `chat.ts`, `client.ts`, `react/index.ts` hook,
wiring `src/index.ts`'s public exports, examples, CI workflow.
