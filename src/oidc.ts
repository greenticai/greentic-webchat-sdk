import type { ResolvedConfig } from "./config.js";
import { GreenticSsoError } from "./errors.js";
import type { TokenSet } from "./types.js";

/** Values needed to build the `/oauth/authorize` URL for the PKCE code request. */
export interface AuthorizeUrlParams {
  codeChallenge: string;
  state: string;
  nonce: string;
}

/**
 * Builds the `<issuer>/oauth/authorize` URL for the PKCE (S256) public-client
 * authorization-code request.
 */
export function buildAuthorizeUrl(cfg: ResolvedConfig, params: AuthorizeUrlParams): string {
  const url = new URL("/oauth/authorize", cfg.issuer);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", cfg.clientId);
  url.searchParams.set("redirect_uri", cfg.redirectUri);
  url.searchParams.set("scope", cfg.scope);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", params.state);
  url.searchParams.set("nonce", params.nonce);
  return url.toString();
}

/** Values needed to exchange an authorization `code` for a `TokenSet`. */
export interface ExchangeCodeParams {
  code: string;
  codeVerifier: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseTokenSet(data: unknown): TokenSet {
  if (!isRecord(data)) {
    throw new GreenticSsoError("token_exchange_failed", "Token response was not a JSON object");
  }

  const { access_token: accessToken, id_token: idToken, expires_in: expiresIn, token_type: tokenType, refresh_token: refreshToken } = data;

  if (typeof accessToken !== "string" || accessToken.length === 0) {
    throw new GreenticSsoError("token_exchange_failed", "Token response missing access_token");
  }
  if (typeof idToken !== "string" || idToken.length === 0) {
    throw new GreenticSsoError("token_exchange_failed", "Token response missing id_token");
  }
  if (typeof expiresIn !== "number" || !Number.isFinite(expiresIn)) {
    throw new GreenticSsoError("token_exchange_failed", "Token response missing or invalid expires_in");
  }
  if (typeof tokenType !== "string" || tokenType.length === 0) {
    throw new GreenticSsoError("token_exchange_failed", "Token response missing token_type");
  }

  const tokens: TokenSet = {
    accessToken,
    idToken,
    expiresIn,
    tokenType,
  };
  if (typeof refreshToken === "string" && refreshToken.length > 0) {
    tokens.refreshToken = refreshToken;
  }
  return tokens;
}

/**
 * Exchanges an authorization `code` (+ PKCE `codeVerifier`) for a `TokenSet`
 * by POSTing to `<issuer>/oauth/token` as `application/x-www-form-urlencoded`.
 */
export async function exchangeCode(cfg: ResolvedConfig, params: ExchangeCodeParams): Promise<TokenSet> {
  const body = new URLSearchParams();
  body.set("grant_type", "authorization_code");
  body.set("code", params.code);
  body.set("redirect_uri", cfg.redirectUri);
  body.set("client_id", cfg.clientId);
  body.set("code_verifier", params.codeVerifier);

  const response = await fetch(`${cfg.issuer}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!response.ok) {
    throw new GreenticSsoError("token_exchange_failed", `Token exchange failed with HTTP ${response.status}`);
  }

  const data: unknown = await response.json();
  return parseTokenSet(data);
}

/**
 * Refreshes a `TokenSet` using a `refresh_token`, POSTing to
 * `<issuer>/oauth/token` as `application/x-www-form-urlencoded`
 * (`grant_type=refresh_token`).
 */
export async function refreshTokens(cfg: ResolvedConfig, refreshToken: string): Promise<TokenSet> {
  const body = new URLSearchParams();
  body.set("grant_type", "refresh_token");
  body.set("refresh_token", refreshToken);
  body.set("client_id", cfg.clientId);

  const response = await fetch(`${cfg.issuer}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!response.ok) {
    throw new GreenticSsoError("token_refresh_failed", `Token refresh failed with HTTP ${response.status}`);
  }

  const data: unknown = await response.json();
  return parseTokenSet(data);
}

/** Values needed to build the `/oauth/logout` (end_session) URL. */
export interface EndSessionParams {
  idTokenHint?: string;
  postLogoutRedirectUri?: string;
}

/** Builds the `<issuer>/oauth/logout` (end_session) URL. */
export function endSessionUrl(cfg: ResolvedConfig, params: EndSessionParams = {}): string {
  const url = new URL("/oauth/logout", cfg.issuer);
  if (isNonEmpty(params.idTokenHint)) {
    url.searchParams.set("id_token_hint", params.idTokenHint);
  }
  if (isNonEmpty(params.postLogoutRedirectUri)) {
    url.searchParams.set("post_logout_redirect_uri", params.postLogoutRedirectUri);
  }
  return url.toString();
}

function isNonEmpty(value: string | undefined): value is string {
  return typeof value === "string" && value.length > 0;
}
