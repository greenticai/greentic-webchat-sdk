/**
 * Illustrative drop-in for an app page embedding the Greentic webchat
 * widget: logs a user into Greentic SSO and mints an identity-bound
 * DirectLine chat token via `@greentic/sso/webchat`.
 *
 * NOT built by CI or bundled by `tsup` (see `examples/README.md`) — this
 * file exists to be copied into a real integration and adapted, and to
 * demonstrate the SDK's public surface end-to-end. It needs a real tenant
 * with `redirectUri` registered via the Greentic admin managed-SSO
 * redirect-URIs surface (see the package README's Prerequisite section) to
 * actually run.
 */
import { createGreenticWebchatSso } from "@greentic/sso/webchat";

const sso = createGreenticWebchatSso({
  tenant: "acme",
  clientId: "webchat-gui", // the platform's fixed webchat client convention
  redirectUri: "https://app.acme.example/examples/webchat/callback.html",
  // chatApiBase: "https://acme.greentic-id.com/v1/messaging/webchat/acme",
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

// Example: mint a chat token once signed in, and hand it to your
// DirectLine/webchat widget of choice.
async function getChatTokenExample(): Promise<void> {
  if (!sso.isAuthenticated()) return;
  const chatToken = await sso.getChatToken();
  console.log("chat token minted", chatToken);
}

sso.onIdentity((identity) => {
  if (identity) {
    getChatTokenExample().catch((err: unknown) => {
      console.error("getChatToken failed", err);
    });
  }
});
