# @greentic/sso

Framework-agnostic TypeScript SDK for logging a user into **Greentic SSO**
(OIDC public client, PKCE, passkey via Tenant Manager) from **any browser
app**. Login gets you a verified `Identity` plus `getAccessToken()` — a live
bearer token you can send to any Greentic API. The core package has zero
runtime dependencies and ships ESM, CJS, and an IIFE global (`GreenticSso`)
for drop-in `<script>` usage.

Three entry points:

- **`@greentic/sso`** — the general SSO core: login, identity, session,
  `getAccessToken()`/`getIdToken()`. Use this for any app that just needs
  "who is this user" + "a bearer token for my API calls."
- **`@greentic/sso/webchat`** — optional binding on top of the core that
  mints an identity-bound DirectLine chat token, for apps embedding the
  Greentic webchat widget.
- **`@greentic/sso/react`** — a `useGreenticSso` hook wrapping the core
  (peer dependency: `react`).

## Install

```bash
npm install @greentic/sso
```

## Prerequisite: register your redirect URI

Before integrating, register your `redirectUri` (the exact URL of your
callback page — exact string match, no wildcards) via the Greentic admin
**managed-SSO redirect-URIs** surface for your tenant's public client. Login
will fail at the authorize step against an unregistered `redirectUri`.

## Quick start (general)

**App page** — creates the client, logs in via a popup, and uses the
resulting identity to call any Greentic API with a bearer token:

```ts
import { createGreenticSso } from "@greentic/sso";

const sso = createGreenticSso({
  tenant: "acme",
  clientId: "acme-web-app", // your app's own registered public client_id
  redirectUri: "https://app.acme.example/sso-callback.html",
});

document.getElementById("login-button")?.addEventListener("click", async () => {
  const identity = await sso.login(); // opens the popup; resolves on success
  console.log("logged in as", identity.sub, identity.email);

  const accessToken = await sso.getAccessToken(); // live bearer token
  const response = await fetch("https://api.acme.example/v1/me", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  console.log(await response.json());
});

sso.onIdentity((identity) => {
  // fires on login and logout — update your UI here
});
```

**Callback page** — served at `redirectUri`; closes the popup and hands the
`code`/`state` back to the opener:

```ts
// sso-callback.html's script
import { completeCallbackFromPopup } from "@greentic/sso";

completeCallbackFromPopup();
```

See `examples/general/` for a complete drop-in pair of pages.

## Config reference

| Field         | Required | Default                                  | Notes                                                                                                                                                       |
| ------------- | -------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tenant`      | yes      | —                                          | Tenant slug; also used to derive `issuer`.                                                                                                                    |
| `issuer`      | no       | `https://<tenant>.greentic-id.com`         | Set explicitly for custom-domain tenants.                                                                                                                     |
| `clientId`    | yes      | —                                          | Your app's **own** registered public (PKCE) `client_id` — registered per-tenant in Tenant Manager, not a value you generate. For the Greentic webchat surface, the platform convention is the fixed `webchat-gui` client. |
| `redirectUri` | yes      | —                                          | Exact-match registered callback URL (see Prerequisite above).                                                                                                 |
| `scope`       | no       | `"openid profile email"`                   | OAuth scope string.                                                                                                                                            |
| `persist`     | no       | `false`                                    | `true` mirrors the session to `sessionStorage`; default is memory-only.                                                                                       |

## Webchat / DirectLine

Apps embedding the Greentic webchat widget need an identity-bound DirectLine
chat token in addition to the general session. Use the `./webchat` entry
instead of building this by hand on top of the core:

```ts
import { createGreenticWebchatSso } from "@greentic/sso/webchat";

const sso = createGreenticWebchatSso({
  tenant: "acme",
  clientId: "webchat-gui", // the platform's fixed webchat client convention
  redirectUri: "https://app.acme.example/sso-callback.html",
});

await sso.login();
const chatToken = await sso.getChatToken(); // identity-bound DirectLine token
// hand chatToken to your DirectLine/webchat widget
```

`createGreenticWebchatSso` builds a normal `GreenticSsoClient` (everything
from the core — `login`/`logout`/`getSession`/`onIdentity`/`getAccessToken`/
`getIdToken`/`isAuthenticated` — is still there) and adds `getChatToken()`.
It automatically appends the `greentic.webchat` scope to whatever `scope`
you pass (or the default), so you don't need to add it yourself. `chatApiBase`
defaults to `<issuer>/v1/messaging/webchat/<tenant>`, but this default is
rarely correct in practice — set `chatApiBase` explicitly to your tenant's
actual webchat chat-token mint endpoint.

See `examples/webchat/` for a complete drop-in pair of pages.

## React

```tsx
import { useGreenticSso } from "@greentic/sso/react";

// Define config OUTSIDE the component (or `useMemo` it) — the hook creates
// one client on mount and never recreates it, so later config changes are
// ignored.
const config = {
  tenant: "acme",
  clientId: "acme-web-app",
  redirectUri: "https://app.acme.example/sso-callback.html",
};

function LoginButton() {
  const { identity, status, error, isAuthenticated, login, logout, getAccessToken } = useGreenticSso(config);

  if (isAuthenticated) {
    return (
      <button
        onClick={async () => {
          const token = await getAccessToken();
          // use `token` as a bearer for any Greentic API call
        }}
      >
        Signed in as {identity?.email ?? identity?.sub} — get access token
      </button>
    );
  }

  return (
    <button disabled={status === "authenticating"} onClick={() => login()}>
      {status === "authenticating" ? "Signing in…" : "Sign in"}
    </button>
  );
}
```

The general hook exposes `getAccessToken`, not `getChatToken` — it wraps the
general core, not the webchat binding. If your React app also needs a
DirectLine chat token, create a `createGreenticWebchatSso` client (from
`@greentic/sso/webchat`) outside the hook — e.g. module-level, or in your own
thin wrapper hook — and call its `getChatToken()` directly; there is no
`useGreenticWebchatSso` hook.

See `examples/react/App.tsx` for a fuller snippet including logout and error
display.

## Security notes

- **Public client, no client secret.** This SDK runs entirely in the
  browser; login uses PKCE (S256), never a client secret.
- **Tokens in memory by default.** Set `persist: true` to opt into
  `sessionStorage` (cleared when the tab closes); the default keeps tokens
  out of any browser storage.
- **Popup origin/state/nonce protections.** The popup listener only accepts
  a `postMessage` from the exact origin of your configured `redirectUri`;
  the OAuth `state` (CSRF) is checked against the value sent in the
  authorize request; the OIDC `nonce` (replay) embedded in the `id_token` is
  checked against the value sent in the authorize request. A mismatch on
  either aborts login and no session is established.
- **No browser-side signature verification.** The `id_token` is decoded
  client-side for its claims (for UI purposes only) but its signature is
  **not** verified in the browser. Trust is server-side: any Greentic API
  (including the DirectLine chat-token mint) independently re-verifies the
  bearer access token against the tenant-pinned issuer before honoring it.
  Never treat the decoded `Identity` as an auth check on its own — the
  actual authorization boundary is always the server that re-verifies the
  bearer token.

## Non-goals (v1)

- Inline/cross-origin passkey (`navigator.credentials`) — passkey happens
  inside the issuer's hosted login page during the popup round trip; this
  SDK never calls WebAuthn APIs directly.
- A backend-for-frontend (BFF) / confidential-client flow.
- Vue, Svelte, or other framework wrappers (React only, via `/react`).

## Verify end-to-end without publishing

You can prove the SDK works end-to-end — real popup login, `getAccessToken()`
against a live tenant, and (via the webchat binding) a real identity-bound
DirectLine chat token with `verified: true` on the decoded claims — against a
dev tenant, without ever publishing to npm.

**Per-tenant prerequisites** (via the Greentic admin), before you start:

1. Register an OIDC public client for the tenant (no client secret) — for
   the webchat demo, that's the `webchat-gui` client convention.
2. Register the exact `redirectUri` you'll use for the demo — e.g.
   `http://localhost:5173/callback.html` — via the **managed-SSO
   redirect-URIs** surface. This is an exact string match; no wildcards.
3. Set `oidc_issuer` on the tenant's webchat provider so the chat-token
   mint endpoint trusts tokens from that issuer.

**Run the demo:**

```bash
npm run build   # produces dist/ — the demo imports the real build, not src/
npm run demo    # starts Vite; open the printed http://localhost:5173 URL
```

In the config panel, fill in `tenant`, `clientId`, and `redirectUri`
(prefilled to `<origin>/callback.html`; only override `issuer` /
`chatApiBase` for a non-default setup). Click **Sign in** — a popup opens
against the tenant's hosted login. After it completes, click **Get chat
token**: the page decodes the DirectLine JWT client-side and renders every
claim, with a prominent `verified` readout. A working setup shows
`verified: true` alongside the real `sub`/`email` from your login.

**Negative check.** Leave `oidc_issuer` unset (or set it to the wrong
value) on the tenant's webchat provider, then click **Get chat token**
again: the mint endpoint rejects the access token and the demo surfaces a
`GreenticSsoError` with code `unauthorized` (a 401) — confirming the trust
boundary is enforced server-side, not just in the browser.

**Validate the actual npm artifact**, no publish required:

```bash
npm run smoke:pack
```

This builds, packs the exact tarball `npm publish` would ship, installs it
fresh into a throwaway project, and confirms `@greentic/sso`,
`@greentic/sso/webchat`, and `@greentic/sso/react` all resolve and expose
their documented exports. Prints `PASS`/`FAIL`.

You can also install straight from GitHub before the package is on npm:

```bash
npm install github:greenticai/greentic-webchat-sdk
```

(`demo/` and `scripts/` are dev-only — neither ships in the published
package; see `files` in `package.json`.)

## Development

See `docs/plan.md` for the original implementation plan and API freeze, and
`docs/refactor-general-sso.md` for the generalize-to-`@greentic/sso` design.

```bash
npm run check   # typecheck + lint + test + build
```

## Releasing

**Automated (preferred).** Bump `"version"` in `package.json`, merge to
`main`, then create a GitHub Release with tag `vX.Y.Z`. Publishing a release
(type `published`) triggers `.github/workflows/release.yml`, which runs
`npm run check` and then `npm publish --provenance --access public`.
Prerequisites: an `NPM_TOKEN` repo secret (npm automation token with publish
rights) and membership/ownership set up for the `@greentic` npm org.

**Manual fallback**, if CI publishing is unavailable:

```bash
npm login
npm run check
npm publish --access public
```

**Pre-publish consumption.** Before the package is on npm, consumers can
still install straight from GitHub:

```bash
npm install github:greenticai/greentic-webchat-sdk
```

This works because the `prepare` script (`npm run build`) runs automatically
on install, producing `dist/` even though it isn't committed to the repo.
