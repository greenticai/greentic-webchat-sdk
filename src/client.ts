import type { GreenticSsoConfig } from "./config.js";
import { resolveConfig } from "./config.js";
import { GreenticSsoError } from "./errors.js";
import { buildAuthorizeUrl, endSessionUrl, exchangeCode, refreshTokens } from "./oidc.js";
import { openAuthPopup } from "./popup.js";
import { codeChallengeFromVerifier, generateCodeVerifier, randomUrlToken } from "./pkce.js";
import { decodeIdentity, decodeIdTokenPayload, isExpired, sessionFromTokens, SessionStore } from "./session.js";
import type { Identity, Session } from "./types.js";

/** The public, framework-agnostic Greentic SSO client. */
export interface GreenticSsoClient {
  /** Runs the popup PKCE login round-trip end-to-end; resolves with the logged-in `Identity`. */
  login(): Promise<Identity>;
  /** Clears the session (and, optionally, ends the issuer session too). */
  logout(opts?: { endSession?: boolean }): Promise<void>;
  /** The current `Session`, or `null` when not logged in. */
  getSession(): Session | null;
  /** Subscribes to identity changes (login/logout). Returns an unsubscribe function. */
  onIdentity(cb: (id: Identity | null) => void): () => void;
  /**
   * Returns a live access token, suitable as a bearer for any Greentic API.
   * Refreshes via the session's `refresh_token` when the current session is
   * expired; throws `session_expired` when expired with no `refresh_token`,
   * or `not_authenticated` when there is no session at all.
   */
  getAccessToken(): Promise<string>;
  /** Returns the current `id_token`. Throws `not_authenticated` when there is no session. */
  getIdToken(): string;
  /** Whether a non-expired session currently exists. */
  isAuthenticated(): boolean;
}

/** Creates a `GreenticSsoClient` bound to the given (validated at construction) config. */
export function createGreenticSso(config: GreenticSsoConfig): GreenticSsoClient {
  const cfg = resolveConfig(config);
  const store = new SessionStore({ persist: cfg.persist });
  const subscribers = new Set<(id: Identity | null) => void>();

  function notify(identity: Identity | null): void {
    for (const cb of subscribers) {
      try {
        cb(identity);
      } catch {
        // A subscriber threw: isolate it so one bad callback can't break the
        // notify loop for the remaining subscribers, nor propagate into the
        // caller of login()/logout() (which would leave login
        // committed-but-rejected, or skip logout's endSession navigation).
        // Never log here — identity/token data must not hit logs.
      }
    }
  }

  async function login(): Promise<Identity> {
    const verifier = generateCodeVerifier();
    const codeChallenge = await codeChallengeFromVerifier(verifier);
    const state = randomUrlToken();
    const nonce = randomUrlToken();

    const authorizeUrl = buildAuthorizeUrl(cfg, { codeChallenge, state, nonce });

    // Popup model: verifier/state/nonce live only in this closure for the
    // duration of the round trip — the opener page stays alive throughout,
    // so there is nothing to persist across a navigation.
    const { code } = await openAuthPopup(authorizeUrl, {
      expectedOrigin: new URL(cfg.redirectUri).origin,
      expectedState: state,
    });

    const tokens = await exchangeCode(cfg, { code, codeVerifier: verifier });

    const idTokenNonce = decodeIdTokenPayload(tokens.idToken).nonce;
    if (typeof idTokenNonce !== "string" || idTokenNonce !== nonce) {
      throw new GreenticSsoError("nonce_mismatch", "id_token nonce did not match the request nonce");
    }

    const session = sessionFromTokens(tokens, Date.now());
    const identity = decodeIdentity(tokens.idToken);

    store.set(session);
    notify(identity);
    return identity;
  }

  async function logout(opts: { endSession?: boolean } = {}): Promise<void> {
    const current = store.get();
    store.clear();
    notify(null);

    if (!opts.endSession) return;
    if (typeof window === "undefined") return;

    const url = endSessionUrl(cfg, {
      idTokenHint: current?.tokens.idToken,
      postLogoutRedirectUri: cfg.redirectUri,
    });
    window.location.href = url;
  }

  function getSession(): Session | null {
    return store.get();
  }

  function onIdentity(cb: (id: Identity | null) => void): () => void {
    subscribers.add(cb);
    return () => {
      subscribers.delete(cb);
    };
  }

  function isAuthenticated(): boolean {
    const session = store.get();
    return session !== null && !isExpired(session, Date.now());
  }

  async function getAccessToken(): Promise<string> {
    const session = store.get();
    if (!session) {
      throw new GreenticSsoError("not_authenticated", "getAccessToken called with no active session");
    }

    const now = Date.now();
    if (!isExpired(session, now)) {
      return session.tokens.accessToken;
    }

    const refreshToken = session.tokens.refreshToken;
    if (!refreshToken) {
      throw new GreenticSsoError("session_expired", "Session expired and no refresh_token is available");
    }
    const refreshedTokens = await refreshTokens(cfg, refreshToken);
    const refreshedSession = sessionFromTokens(refreshedTokens, now);
    store.set(refreshedSession);
    return refreshedSession.tokens.accessToken;
  }

  function getIdToken(): string {
    const session = store.get();
    if (!session) {
      throw new GreenticSsoError("not_authenticated", "getIdToken called with no active session");
    }
    return session.tokens.idToken;
  }

  return { login, logout, getSession, onIdentity, getAccessToken, getIdToken, isAuthenticated };
}
