# SDK Part B — React hook, docs, examples (+ two folded review fixes)

## Scope

Final feature slice of Part B: `src/react/index.ts` (`useGreenticSso`), `README.md`,
`examples/vanilla/` + `examples/react/`, plus two small review fixes folded into the already-
approved core (`src/client.ts`, `src/index.ts`).

## Part 1 — folded review fixes

- **`src/client.ts` `notify()`**: each subscriber callback is now called inside its own
  `try/catch`. Previously a throwing `onIdentity` subscriber aborted the `for` loop and
  propagated out of `notify()`, which (being called synchronously inside `login()`/`logout()`)
  meant one bad subscriber could reject an otherwise-successful `login()` (session already
  committed to the store, but the caller saw a throw) or abort `logout()` before its
  `endSession` navigation ran. The catch is a bare swallow — no logging, per the security
  invariant that tokens/identity never hit logs. Test added:
  `client.test.ts` → `onIdentity > "a throwing subscriber does not prevent other subscribers
  from being notified, nor make login() reject"` — asserts a throwing subscriber and a
  well-behaved subscriber are both invoked exactly once and `login()` still resolves.
- **`src/index.ts`**: added `export type { TokenSet }` (alongside the existing `Identity`,
  `Session` type exports) so consumers reading `session.tokens` by name have the type in scope
  without reaching into `dist/` internals.

## Part 2 — `useGreenticSso` (TDD)

Wrote `src/react/index.test.tsx` first (9 cases, all initially failing against the placeholder
`export {}` entry), then implemented `src/react/index.ts` to make them pass:

- Stable client: `useRef` lazy-init (`if (clientRef.current === null) clientRef.current =
  createGreenticSso(config)`), never recreated on re-render. JSDoc on the hook documents that
  `config` must be stable/memoized by the caller — later `config` values are ignored.
- State: `identity`, `status` (`'idle' | 'authenticating' | 'authenticated' | 'error'`), `error:
  GreenticSsoError | null`. Seeded from `client.getSession()` both in the `useState` initializer
  and again in the mount `useEffect` (covers the edge case of a session appearing between the
  initializer running and the effect subscribing).
- `useEffect` (deps `[client]`, so runs once for the component's lifetime) subscribes via
  `client.onIdentity(...)`, deriving `status` from identity presence; returns the client's
  unsubscribe as cleanup.
- `login`/`logout` are `useCallback`-memoized wrappers: set `status: 'authenticating'` and clear
  `error` before calling the client, catch and normalize any thrown value into a
  `GreenticSsoError` (`toSsoError`, no `any`) into `error` + `status: 'error'`, then **rethrow**
  (callers can still `try/catch` `login()`/`logout()` themselves). On `login` success the
  wrapper also explicitly sets `status: 'authenticated'`; on `logout` success it does not
  force a status — the `onIdentity` subscription already flips identity → `null` and
  status → `'idle'` (this mirrors the real client, where `notify(null)` fires synchronously,
  before any `await`, inside `logout()`).
- `getChatToken` is a thin `useCallback` pass-through.
- The `/react` entry re-exports `GreenticSsoConfig`, `Identity`, `Session`, `TokenSet`,
  `GreenticSsoClient`, `GreenticSsoError`, `createGreenticSso` for convenience so a React-only
  consumer doesn't need a second import from the core package.

One test-authoring gotcha worth recording: my first fake `GreenticSsoClient.login()` in the test
called its `onIdentity` subscriber **synchronously with no `await`**, which meant the
subscriber's `setStatus('authenticated')` update landed in the same `act()` flush as the hook's
own `setStatus('authenticating')`, making the intermediate `'authenticating'` value unobservable
in the test. Fixed by adding `await Promise.resolve()` before the fake subscriber fires — this
also more accurately mirrors the real client, where `notify()` only runs after real async work
(popup round trip / token exchange), never in the same microtask turn as the `login()`/`logout()`
call itself.

## Part 3 — docs + examples

- **`README.md`**: replaced the "under construction" stub with purpose paragraph, install,
  vanilla quick start (app page + callback page), config reference table, React usage, the
  redirect-URI registration prerequisite, security notes (public client / in-memory tokens by
  default / popup origin+state+nonce / no browser-side signature verification — trust is
  server-side at the DirectLine mint), and non-goals v1.
- **`examples/vanilla/`**: `index.html` + `main.ts` (login/logout buttons, identity render,
  `getChatToken` on sign-in) + `callback.html` + `callback.ts` (`completeCallbackFromPopup()`).
- **`examples/react/App.tsx`**: `useGreenticSso` usage snippet (login/logout, error display,
  chat-token mint).
- **`examples/README.md`**: notes these need a real tenant + registered `redirectUri` to run.
- Verified `examples/` is excluded from both `tsconfig.json`'s `include` (unchanged — it already
  only listed `src`/config files) and `tsup.config.ts`'s entries (unchanged — explicit
  `src/index.ts` / `src/react/index.ts` only), so `npm run typecheck`/`npm run build` never touch
  it. Confirmed `npx eslint examples` also passes cleanly on its own.

## Gate

`npm run check` (typecheck → lint → test → build), foreground, all green:

- `tsc --noEmit`: clean.
- `eslint .`: clean (including `examples/`).
- `vitest run`: **119 tests / 10 files passed** (was 109 before this task's 10 new tests: 1
  `notify()` isolation test in `client.test.ts` + 9 in the new `react/index.test.tsx`).
- `tsup` build: both entries (`index`, `react/index`) build ESM+CJS(+IIFE for core)+`.d.ts`
  successfully; `react` external, not bundled into either output.

## Concerns / follow-ups (none blocking)

- The hook does not poll/refresh `status`/`isAuthenticated` on OIDC session expiry between
  renders (matches `client.isAuthenticated()`'s own point-in-time semantics — no interval timer
  exists anywhere in the core either). A caller wanting a live "session about to expire" signal
  would need to call `getChatToken()` (which does refresh-on-demand) or poll `isAuthenticated`
  themselves; out of scope for this slice.
- Examples are illustrative only (not wired into any dev server or CI); `examples/README.md`
  says so explicitly.
