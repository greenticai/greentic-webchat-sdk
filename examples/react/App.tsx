/**
 * Illustrative React usage of `@greentic/sso/react`.
 *
 * NOT built by CI or bundled by `tsup` (see `examples/README.md`) — copy
 * and adapt into a real app. Needs a real tenant with `redirectUri`
 * registered via the Greentic admin managed-SSO redirect-URIs surface (see
 * the package README's Prerequisite section) to actually run.
 *
 * This is the general hook — it exposes `getAccessToken`, suitable as a
 * bearer for any Greentic API, not `getChatToken`. A React app that also
 * needs a DirectLine chat token should build a `createGreenticWebchatSso`
 * client (from `@greentic/sso/webchat`) outside this hook and call its
 * `getChatToken()` directly — see `examples/webchat/main.ts` for the
 * vanilla-JS equivalent.
 */
import { useGreenticSso } from "@greentic/sso/react";

// Define config OUTSIDE the component (or `useMemo` it): the hook creates
// one client on mount and never recreates it — later config changes are
// ignored.
const config = {
  tenant: "acme",
  clientId: "acme-web-app",
  redirectUri: "https://app.acme.example/examples/general/callback.html",
};

export function App(): JSX.Element {
  const { identity, status, error, isAuthenticated, login, logout, getAccessToken } = useGreenticSso(config);

  if (isAuthenticated) {
    return (
      <div>
        <p>Signed in as {identity?.email ?? identity?.sub}</p>
        <button
          onClick={() => {
            getAccessToken()
              .then((token) => console.log("access token", token))
              .catch((err: unknown) => console.error("getAccessToken failed", err));
          }}
        >
          Get access token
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
