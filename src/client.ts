import type { GreenticSsoConfig } from "./config.js";
import { resolveConfig } from "./config.js";
import { GreenticSsoError } from "./errors.js";
import { buildAuthorizeUrl, endSessionUrl, exchangeCode, refreshTokens } from "./oidc.js";
import { openAuthPopup } from "./popup.js";
import { codeChallengeFromVerifier, generateCodeVerifier, randomUrlToken } from "./pkce.js";
import { decodeIdentity, decodeIdTokenPayload, isExpired, sessionFromTokens, SessionStore } from "./session.js";
import { mintChatToken } from "./chat.js";
import type { Identity, Session } from "./types.js";

/** The public, framework-agnostic Greentic Webchat SSO client. */
export interface GreenticSsoClient {
  /** Runs the popup PKCE login round-trip end-to-end; resolves with the logged-in `Identity`. */
  login(): Promise<Identity>;
  /** Clears the session (and, optionally, ends the issuer session too). */
  logout(opts?: { endSession?: boolean }): Promise<void>;
  /** The current `Session`, or `null` when not logged in. */
  getSession(): Session | null;
  /** Subscribes to identity changes (login/logout). Returns an unsubscribe function. */
  onIdentity(cb: (id: Identity | null) => void): () => void;
  /** Mints (and caches) an identity-bound DirectLine chat token. */
  getChatToken(): Promise<string>;
  /** Whether a non-expired session currently exists. */
  isAuthenticated(): boolean;
}

/** Re-mint the cached chat token once its remaining lifetime drops below this margin. */
const CHAT_TOKEN_REFRESH_MARGIN_MS = 30_000;

interface CachedChatToken {
  token: string;
  expiresAt: number;
}

/** Creates a `GreenticSsoClient` bound to the given (validated at construction) config. */
export function createGreenticSso(config: GreenticSsoConfig): GreenticSsoClient {
  const cfg = resolveConfig(config);
  const store = new SessionStore({ persist: cfg.persist });
  const subscribers = new Set<(id: Identity | null) => void>();
  let cachedChatToken: CachedChatToken | null = null;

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
    cachedChatToken = null;
    notify(identity);
    return identity;
  }

  async function logout(opts: { endSession?: boolean } = {}): Promise<void> {
    const current = store.get();
    store.clear();
    cachedChatToken = null;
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

  async function getChatToken(): Promise<string> {
    const session = store.get();
    if (!session) {
      throw new GreenticSsoError("not_authenticated", "getChatToken called with no active session");
    }

    const now = Date.now();

    if (cachedChatToken && cachedChatToken.expiresAt - now > CHAT_TOKEN_REFRESH_MARGIN_MS) {
      return cachedChatToken.token;
    }

    let activeSession = session;
    if (isExpired(activeSession, now)) {
      const refreshToken = activeSession.tokens.refreshToken;
      if (!refreshToken) {
        throw new GreenticSsoError("session_expired", "Session expired and no refresh_token is available");
      }
      const refreshedTokens = await refreshTokens(cfg, refreshToken);
      activeSession = sessionFromTokens(refreshedTokens, now);
      store.set(activeSession);
    }

    const minted = await mintChatToken(cfg, activeSession.tokens.accessToken);
    cachedChatToken = { token: minted.token, expiresAt: now + minted.expiresIn * 1000 };
    return minted.token;
  }

  return { login, logout, getSession, onIdentity, getChatToken, isAuthenticated };
}
