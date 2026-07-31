# SDK Part B — popup, callback, chat modules (+ core hardening)

## Scope

Continues `@greentic/webchat-sso` Part B on top of the reviewed core (pkce/config/oidc/session).
Adds the three browser-boundary modules from `docs/plan.md` task 6-7 (`popup.ts`, `callback.ts`,
`chat.ts`), TDD'd with vitest + jsdom, and folds in 3 small review fixes to the existing core.
`client.ts`, `src/index.ts` public surface, and react wiring are explicitly **not** touched —
scheduled for a later task per the brief.

## Part 1 — folded-in review fixes

1. **`src/oidc.ts` `parseTokenSet` — `expires_in` non-finite guard.**
   `typeof expiresIn !== "number"` previously accepted `NaN`/`Infinity`, which would make
   `isExpired` always return `false` (session never expires) if an issuer ever sent a malformed
   value. Tightened to `typeof expiresIn !== "number" || !Number.isFinite(expiresIn)` →
   `token_exchange_failed`. Tests added in `src/oidc.test.ts`: `expires_in: "abc"` and
   `expires_in: Infinity`.

2. **`src/config.ts` `resolveConfig` — tenant validation.**
   `tenant` was only checked non-empty before being interpolated into
   `https://${tenant}.greentic-id.com`; a malformed value (e.g. containing `/`) would surface as
   a raw `TypeError` from `new URL()` deep inside `oidc.ts` instead of a typed SDK error at config
   time. Added `TENANT_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9-]*$/` validation in `resolveConfig` →
   throws `GreenticSsoError("invalid_tenant")`. Tests added in `src/config.test.ts`: a
   path-traversal-shaped tenant and a leading-hyphen tenant.

3. **`src/session.ts` `decodeIdentity` — non-boolean `verified` claim fails closed.**
   No code change needed — `verified = verifiedClaim === true` already fails closed for any
   non-strict-boolean value. Locked the behavior with a new test in `src/session.test.ts`:
   `verified: "true"` (string) decodes to `verified: false`.

## Part 2 — new modules

### `src/popup.ts` — `openAuthPopup(url, opts)`

Opens the auth popup via `window.open`, listens for `message` events, and resolves/rejects
`Promise<{ code, state }>`. Security-critical acceptance logic:

- Accepts a message **only** when `event.origin === expectedOrigin` **and**
  `event.data?.type === "greentic-sso"` — anything else (foreign origin, wrong shape) is silently
  ignored, never accepted, never causes a settle. Covered by a test that dispatches a
  foreign-origin message with a matching `state`/correct shape first, then the real one, and
  asserts the promise resolves from the real one only.
- `state` is checked against `expectedState`; mismatch → `GreenticSsoError("state_mismatch")`.
- `window.open` returning `null` (popup blocked) → `GreenticSsoError("popup_blocked")`, rejected
  synchronously before any listener is attached.
- Popup closed by the user before completing (polled every 500ms via `popup.closed`) →
  `GreenticSsoError("popup_closed")`.
- `timeoutMs` (default 5 min) elapses with no message → `GreenticSsoError("popup_timeout")`, and
  the popup is closed (best-effort, swallowed if it throws).
- A single `settle()` gate guarantees the message listener is removed and both timers
  (`clearInterval`/`clearTimeout`) are cleared exactly once, on every exit path — covered by
  dedicated "no leak" tests spying on `removeEventListener`/`clearInterval`/`clearTimeout`.

### `src/callback.ts` — `completeCallbackFromPopup(opts?)` + `parseCallbackParams(search, hash)`

- `parseCallbackParams` is a pure function: reads `code`/`state`/`error`/`error_description` from
  a `search` string, falling back to `hash` per field when absent from `search` (handles both a
  leading `?`/`#` and a bare query string). Unit-tested independently of any DOM state.
- `completeCallbackFromPopup` reads `window.location.search`/`.hash`, and if `window.opener`
  exists, posts `{type:"greentic-sso", code, state}` (or `{type:"greentic-sso", error, state}` on
  the error path) to it at `opts.allowedOrigin ?? window.location.origin` — mirroring the
  `popup.ts`/admin `ssoPopup.ts` `postMessage {type:'greentic-sso'}` convention. `window.close()`
  is always attempted afterward, wrapped in try/catch so the function **never throws**, including
  when there is no opener (no-op post, close still attempted) or when `window.close()` itself
  throws.

### `src/chat.ts` — `mintChatToken(cfg, accessToken)`

`POST ${cfg.chatApiBase}/token` with `Authorization: Bearer <accessToken>` + `Accept:
application/json`. `401` → `GreenticSsoError("unauthorized")`; any other non-2xx →
`GreenticSsoError("chat_token_failed")`; response body is parsed through a typed guard
(`{token: string, expires_in: number-finite}` → camelCased `{token, expiresIn}`), malformed body
→ `chat_token_failed`. Explicit tests assert the bearer token never appears in any thrown error
`.message`, on both the 401 path and the malformed-body path (also checked the minted token
itself never leaks).

## Gate results

```
npm run check   # typecheck && lint && test && build
```

- `typecheck` — clean (`tsc --noEmit`).
- `lint` — clean (`eslint .`, `@typescript-eslint/no-explicit-any` at `error`; zero `any` used
  anywhere in the new/changed code — `unknown` + type guards throughout, per the hard constraint).
- `test` — **8 test files, 81 tests, all passing** (up from the prior core-only suite; +3 new
  test files for popup/callback/chat, +6 new test cases folded into the 3 existing core suites).
- `build` — `tsup` succeeds (ESM/CJS/IIFE + `.d.ts` for both `index` and `react/index` entries).

## Post-review fixes (round 2)

Review verdict: Needs-fixes. Headline security property (foreign-origin messages can never
resolve `openAuthPopup`) confirmed good. Four items addressed, `npm run check` re-run green.

1. **[Important] `popup.ts` — error branch skipped the `state` check.** Every other branch
   validated `record.state === expectedState` first; the OAuth-error branch settled+rejected on
   `record.error` alone, so a stale/replayed error message from the correct origin could reject
   an unrelated in-flight call. Moved the `state` validation above the error-shape check so
   `state` is validated regardless of message shape. New tests in `src/popup.test.ts`:
   `"rejects with the OAuth error when origin+state are correct and an error is reported"` and
   `"rejects with state_mismatch (not the OAuth error) when an error message has the wrong
   state"` — this branch previously had zero coverage.

2. **[Important] `error_description` dropped end-to-end.** `popup.ts` read
   `record.error_description` (snake_case) but `callback.ts` only ever posted
   `{type,error,state}` — the description never survived the round trip. Standardized on
   camelCase `errorDescription` everywhere: `completeCallbackFromPopup` now includes it in the
   posted message on the error path, and `popup.ts` reads `record.errorDescription` and surfaces
   it as the `GreenticSsoError` message. Updated the existing callback error-path test to assert
   `errorDescription` is posted, and added
   `"the errorDescription posted by completeCallbackFromPopup survives into the GreenticSsoError
   openAuthPopup rejects with"` in `src/callback.test.ts` — a true round-trip test that runs
   `completeCallbackFromPopup` against a mock opener wired to actually dispatch the posted
   message into a live `openAuthPopup` listener.

3. **`callback.ts` `targetOrigin` — clarified only, no behavior change.** Reviewer had flagged the
   default `window.location.origin` as possibly wrong if the callback page were on the issuer's
   origin — it isn't: the OIDC `redirect_uri` is the integrator's own app URL, so the callback
   page and `window.opener` share the integrator origin, and the default is correct. Added an
   explicit JSDoc "Topology note" on `completeCallbackFromPopup` documenting this so it isn't
   re-flagged. `allowedOrigin` remains optional.

4. **[Minor] `config.ts` `TENANT_PATTERN` tightened.** Was `^[a-zA-Z0-9][a-zA-Z0-9-]*$`
   (allowed a trailing hyphen, unbounded length). Now
   `^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$` — DNS-label-shaped: 1-63 chars, no
   leading/trailing hyphen. Added `"throws invalid_tenant for a tenant ending with a hyphen"` in
   `src/config.test.ts`; the existing `invalid_tenant` tests still pass unchanged.

Re-ran `npm run check`: typecheck clean, lint clean (no `any` anywhere), **8 test files, 85 tests
passing** (up from 81 — 4 new tests: 2 in popup.test.ts, 1 in callback.test.ts, 1 in
config.test.ts, plus 1 existing callback test updated for the new `errorDescription` field),
build clean.

## Notes / concerns for the next task (client.ts wiring)

- `popup.ts`'s error-message path (`GreenticSsoError(record.error, ...)`) uses the issuer's raw
  OAuth `error` string as the SDK error `code` (e.g. `access_denied`). This is intentional —
  propagates the upstream reason verbatim — but `client.ts` should not assume it's one of the
  SDK's own fixed code strings when branching.
- `chat.ts`/`popup.ts`/`callback.ts` are unwired: not exported from `src/index.ts` yet, per the
  brief's explicit "don't wire client.ts/index.ts yet." `client.ts` will need to own popup
  lifecycle (open URL from `buildAuthorizeUrl` + pkce state/nonce, feed `expectedOrigin` from the
  resolved issuer origin, pass the resulting `code` into `exchangeCode`).
