/**
 * Illustrative React usage of `@greentic/webchat-sso/react`.
 *
 * NOT built by CI or bundled by `tsup` (see `examples/README.md`) — copy
 * and adapt into a real app. Needs a real tenant with `redirectUri`
 * registered via the Greentic admin managed-SSO redirect-URIs surface (see
 * the package README's Prerequisite section) to actually run.
 */
import { useGreenticSso } from "@greentic/webchat-sso/react";

// Define config OUTSIDE the component (or `useMemo` it): the hook creates
// one client on mount and never recreates it — later config changes are
// ignored.
const config = {
  tenant: "acme",
  clientId: "webchat-widget",
  redirectUri: "https://app.acme.example/examples/vanilla/callback.html",
};

export function App(): JSX.Element {
  const { identity, status, error, isAuthenticated, login, logout, getChatToken } = useGreenticSso(config);

  if (isAuthenticated) {
    return (
      <div>
        <p>Signed in as {identity?.email ?? identity?.sub}</p>
        <button
          onClick={() => {
            getChatToken()
              .then((token) => console.log("chat token", token))
              .catch((err: unknown) => console.error("getChatToken failed", err));
          }}
        >
          Get chat token
        </button>
        <button onClick={() => void logout()}>Sign out</button>
      </div>
    );
  }

  return (
    <div>
      <button disabled={status === "authenticating"} onClick={() => void login()}>
        {status === "authenticating" ? "Signing in…" : "Sign in"}
      </button>
      {status === "error" && error ? <p role="alert">Sign-in failed: {error.code}</p> : null}
    </div>
  );
}
