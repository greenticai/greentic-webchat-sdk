# @greentic/webchat-sso

Framework-agnostic TypeScript SDK for logging a user into Greentic SSO
(passkey via Tenant Manager) from a third-party/custom webchat, and binding
that server-verified identity to a Greentic DirectLine chat session. The core
package has zero runtime dependencies and ships ESM, CJS, and an IIFE global
(`GreenticSso`) for drop-in `<script>` usage; a separate `@greentic/webchat-sso/react`
entry adds a `useGreenticSso` hook (peer dependency: `react`).

## Install

```bash
npm install @greentic/webchat-sso
```

## Prerequisite: register your redirect URI

Before integrating, register your `redirectUri` (the exact URL of your
callback page — exact string match, no wildcards) via the Greentic admin
**managed-SSO redirect-URIs** surface for your tenant's public client. Login
will fail at the authorize step against an unregistered `redirectUri`.

## Quick start (vanilla)

**App page** — creates the client, logs in via a popup, and mints a chat
token bound to the logged-in identity:

```ts
import { createGreenticSso } from "@greentic/webchat-sso";

const sso = createGreenticSso({
  tenant: "acme",
  clientId: "webchat-widget",
  redirectUri: "https://app.acme.example/sso-callback.html",
});

document.getElementById("login-button")?.addEventListener("click", async () => {
  const identity = await sso.login(); // opens the popup; resolves on success
  console.log("logged in as", identity.sub, identity.email);

  const chatToken = await sso.getChatToken(); // identity-bound DirectLine token
  // hand chatToken to your DirectLine/webchat widget
});

sso.onIdentity((identity) => {
  // fires on login and logout — update your UI here
});
```

**Callback page** — served at `redirectUri`; closes the popup and hands the
`code`/`state` back to the opener:

```ts
// sso-callback.html's script
import { completeCallbackFromPopup } from "@greentic/webchat-sso";

completeCallbackFromPopup();
```

See `examples/vanilla/` for a complete drop-in pair of pages.

## Config reference

| Field         | Required | Default                                        | Notes                                                              |
| ------------- | -------- | ----------------------------------------------- | -------------------------------------------------------------------- |
| `tenant`      | yes      | —                                                | Tenant slug; also used to derive `issuer`/`chatApiBase`.              |
| `issuer`      | no       | `https://<tenant>.greentic-id.com`               | Set explicitly for custom-domain tenants.                             |
| `clientId`    | yes      | —                                                | OAuth public `client_id` registered for your integration.             |
| `redirectUri` | yes      | —                                                | Exact-match registered callback URL (see Prerequisite above).         |
| `chatApiBase` | no       | `<issuer>/v1/messaging/webchat/<tenant>`         | Override only if your chat mint endpoint lives elsewhere.             |
| `scope`       | no       | `"openid profile email greentic.webchat"`        | OAuth scope string.                                                   |
| `persist`     | no       | `false`                                          | `true` mirrors the session to `sessionStorage`; default is memory-only. |

## React usage

```tsx
import { useGreenticSso } from "@greentic/webchat-sso/react";

// Define config OUTSIDE the component (or `useMemo` it) — the hook creates
// one client on mount and never recreates it, so later config changes are
// ignored.
const config = {
  tenant: "acme",
  clientId: "webchat-widget",
  redirectUri: "https://app.acme.example/sso-callback.html",
};

function LoginButton() {
  const { identity, status, error, isAuthenticated, login, logout, getChatToken } = useGreenticSso(config);

  if (isAuthenticated) {
    return (
      <button
        onClick={async () => {
          const token = await getChatToken();
          // hand token to your DirectLine/webchat widget
        }}
      >
        Signed in as {identity?.email ?? identity?.sub} — get chat token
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

See `examples/react/App.tsx` for a fuller snippet including logout and error display.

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
  **not** verified in the browser. Trust is server-side: the Greentic
  DirectLine chat-token mint independently re-verifies the bearer access
  token against the tenant-pinned issuer before minting a chat token. Never
  treat the decoded `Identity` as an auth check on its own — the actual
  authorization boundary is the mint endpoint.

## Non-goals (v1)

- Inline/cross-origin passkey (`navigator.credentials`) — passkey happens
  inside the issuer's hosted login page during the popup round trip; this
  SDK never calls WebAuthn APIs directly.
- A backend-for-frontend (BFF) / confidential-client flow.
- Vue, Svelte, or other framework wrappers (React only, via `/react`).

## Development

See `docs/plan.md` for the full implementation plan and API freeze.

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
