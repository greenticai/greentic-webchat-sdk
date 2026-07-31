/**
 * Shared types used across oidc.ts / session.ts (and, in later tasks,
 * chat.ts / client.ts). Kept separate from session.ts to avoid a circular
 * import between oidc.ts (needs TokenSet) and session.ts (owns the
 * identity/session logic that produces it).
 */

/** Token set returned by the OIDC token endpoint, camelCased for TS callers. */
export interface TokenSet {
  accessToken: string;
  idToken: string;
  refreshToken?: string;
  expiresIn: number;
  tokenType: string;
}

/** Identity decoded (unverified — trust is server-side at mint) from an id_token. */
export interface Identity {
  sub: string;
  email?: string;
  name?: string;
  verified: boolean;
}

/** A logged-in session: the raw tokens, the decoded identity, and absolute expiry. */
export interface Session {
  tokens: TokenSet;
  identity: Identity;
  expiresAt: number;
}
