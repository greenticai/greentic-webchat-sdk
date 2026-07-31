/**
 * Illustrative drop-in for an app page that logs a user into Greentic SSO
 * and calls a Greentic API with the resulting access token.
 *
 * NOT built by CI or bundled by `tsup` (see `examples/README.md`) — this
 * file exists to be copied into a real integration and adapted, and to
 * demonstrate the SDK's public surface end-to-end. It needs a real tenant
 * with `redirectUri` registered via the Greentic admin managed-SSO
 * redirect-URIs surface (see the package README's Prerequisite section) to
 * actually run.
 */
import { createGreenticSso } from "@greentic/sso";

const sso = createGreenticSso({
  tenant: "acme",
  clientId: "acme-web-app", // your app's own registered public client_id
  redirectUri: "https://app.acme.example/examples/general/callback.html",
});

const output = document.getElementById("identity-output");
const loginButton = document.getElementById("login-button");
const logoutButton = document.getElementById("logout-button");

function render(): void {
  if (!output) return;
  const identity = sso.getSession()?.identity;
  output.textContent = identity ? JSON.stringify(identity, null, 2) : "not signed in";
}

sso.onIdentity(() => render());
render();

loginButton?.addEventListener("click", () => {
  sso.login().catch((err: unknown) => {
    console.error("login failed", err);
  });
});

logoutButton?.addEventListener("click", () => {
  sso.logout().catch((err: unknown) => {
    console.error("logout failed", err);
  });
});

// Example: get a live access token once signed in, and use it as a bearer
// token against any Greentic API.
async function callApiExample(): Promise<void> {
  if (!sso.isAuthenticated()) return;
  const accessToken = await sso.getAccessToken();
  console.log("access token", accessToken);
  // e.g. fetch("https://api.acme.example/v1/me", {
  //   headers: { Authorization: `Bearer ${accessToken}` },
  // });
}

sso.onIdentity((identity) => {
  if (identity) {
    callApiExample().catch((err: unknown) => {
      console.error("getAccessToken failed", err);
    });
  }
});
