# Examples

Illustrative drop-ins, not a runnable dev server. To actually run either
example against a real Greentic tenant you need:

- A registered OAuth public `client_id` for your tenant.
- Your `redirectUri` (the URL that serves `callback.html`/`callback.ts`)
  registered exact-match via the Greentic admin managed-SSO redirect-URIs
  surface (see the package README's Prerequisite section).
- A build/serve step of your own choosing (these files import
  `@greentic/webchat-sso` by package name, as a real integrator would after
  `npm install`) — they are copy-and-adapt starting points, not wired into
  this repo's own `tsup`/`vitest`/`tsc` config. `tsconfig.json`'s `include`
  and `tsup.config.ts`'s entries intentionally exclude `examples/` so
  `npm run build`/`npm run typecheck` never try to compile them.

## `vanilla/`

- `index.html` + `main.ts` — the app page: creates the client, wires
  login/logout buttons, mints a chat token once signed in.
- `callback.html` + `callback.ts` — the page served at `redirectUri`; calls
  `completeCallbackFromPopup()` to hand the OAuth result back to the opener
  and close the popup.

## `react/`

- `App.tsx` — a `useGreenticSso` usage snippet (login/logout buttons, error
  display, chat-token mint).
