# Examples

Illustrative drop-ins, not a runnable dev server. To actually run any of
these examples against a real Greentic tenant you need:

- A registered OAuth public `client_id` for your tenant (your own app's
  client for `examples/general/` and `examples/react/`; the platform's
  fixed `webchat-gui` convention for `examples/webchat/`).
- Your `redirectUri` (the URL that serves the example's
  `callback.html`/`callback.ts`) registered exact-match via the Greentic
  admin managed-SSO redirect-URIs surface (see the package README's
  Prerequisite section).
- A build/serve step of your own choosing (these files import
  `@greentic/sso`, `@greentic/sso/webchat`, and `@greentic/sso/react` by
  package name, as a real integrator would after `npm install`) — they are
  copy-and-adapt starting points, not wired into this repo's own
  `tsup`/`vitest`/`tsc` config. `tsconfig.json`'s `include` and
  `tsup.config.ts`'s entries intentionally exclude `examples/` so
  `npm run build`/`npm run typecheck` never try to compile them.

## `general/`

The general SSO flow — no webchat/DirectLine involved.

- `index.html` + `main.ts` — the app page: creates the client (`@greentic/sso`),
  wires login/logout buttons, and calls `getAccessToken()` once signed in
  (logged to the console — swap in your own API call).
- `callback.html` + `callback.ts` — the page served at `redirectUri`; calls
  `completeCallbackFromPopup()` to hand the OAuth result back to the opener
  and close the popup.

## `webchat/`

The webchat/DirectLine variant, for apps embedding the Greentic webchat
widget.

- `index.html` + `main.ts` — the app page: creates the client via
  `createGreenticWebchatSso` (`@greentic/sso/webchat`), wires login/logout
  buttons, and mints a DirectLine chat token once signed in via
  `getChatToken()`.
- `callback.html` + `callback.ts` — same shape as `general/`'s callback page;
  `completeCallbackFromPopup` is a core (`@greentic/sso`) export, not
  webchat-specific.

## `react/`

- `App.tsx` — a `useGreenticSso` (`@greentic/sso/react`) usage snippet
  (login/logout buttons, error display, `getAccessToken`). This is the
  general hook; a React app that also needs a DirectLine chat token should
  build a `createGreenticWebchatSso` client outside the hook and call its
  `getChatToken()` directly.
