import { GreenticSsoError } from "./errors.js";
import { base64UrlDecodeToString } from "./internal/base64url.js";
import type { Identity, Session, TokenSet } from "./types.js";

export type { Identity, Session, TokenSet };

/**
 * Decodes the raw claims out of an id_token's JWT payload segment (base64url
 * JSON, no signature verification — see `decodeIdentity` for the trust note).
 * Shared by `decodeIdentity` and the client's nonce-replay check so both read
 * claims through a single, tested decode path.
 */
export function decodeIdTokenPayload(idToken: string): Record<string, unknown> {
  const segments = idToken.split(".");
  const payloadSegment = segments[1];
  if (segments.length < 2 || payloadSegment === undefined || payloadSegment.length === 0) {
    throw new GreenticSsoError("invalid_id_token", "id_token is not a valid JWT (missing payload segment)");
  }

  let claims: unknown;
  try {
    claims = JSON.parse(base64UrlDecodeToString(payloadSegment));
  } catch {
    throw new GreenticSsoError("invalid_id_token", "id_token payload is not valid base64url JSON");
  }

  if (typeof claims !== "object" || claims === null) {
    throw new GreenticSsoError("invalid_id_token", "id_token payload is not a JSON object");
  }

  return claims as Record<string, unknown>;
}

/**
 * Decodes the `Identity` claims out of an id_token's JWT payload segment.
 *
 * This does NOT verify the JWT signature — id_tokens are only ever consumed
 * client-side to read claims for UI purposes; the trust boundary is
 * server-side, at the token mint (Part A). Never treat this as an auth check.
 */
export function decodeIdentity(idToken: string): Identity {
  const record = decodeIdTokenPayload(idToken);
  const sub = record.sub;
  if (typeof sub !== "string" || sub.length === 0) {
    throw new GreenticSsoError("invalid_id_token", "id_token payload missing sub claim");
  }

  const email = typeof record.email === "string" ? record.email : undefined;
  const name = typeof record.name === "string" ? record.name : undefined;

  // Prefer an explicit `verified` claim; fall back to the OIDC-standard
  // `email_verified`; default to false (unverified) when neither is present.
  const verifiedClaim = "verified" in record ? record.verified : record.email_verified;
  const verified = verifiedClaim === true;

  return { sub, email, name, verified };
}

/** Builds a `Session` from a freshly-minted `TokenSet`, decoding its identity. */
export function sessionFromTokens(tokens: TokenSet, nowMs: number): Session {
  const identity = decodeIdentity(tokens.idToken);
  const expiresAt = nowMs + tokens.expiresIn * 1000;
  return { tokens, identity, expiresAt };
}

/** Whether `session` is expired at `nowMs`, treating the last `skewMs` before expiry as expired too. */
export function isExpired(session: Session, nowMs: number, skewMs = 0): boolean {
  return nowMs >= session.expiresAt - skewMs;
}

function isTokenSet(value: unknown): value is TokenSet {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Record<string, unknown>;
  return typeof r.accessToken === "string" && typeof r.idToken === "string" && typeof r.expiresIn === "number" && typeof r.tokenType === "string";
}

function isIdentity(value: unknown): value is Identity {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Record<string, unknown>;
  return typeof r.sub === "string" && typeof r.verified === "boolean";
}

function isSession(value: unknown): value is Session {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Record<string, unknown>;
  return isTokenSet(r.tokens) && isIdentity(r.identity) && typeof r.expiresAt === "number";
}

const STORAGE_KEY = "greentic-sso-session";

/** Feature-detects `sessionStorage` (absent in non-browser/test environments, or blocked). */
function getSessionStorage(): Storage | undefined {
  try {
    const globalWithStorage = globalThis as typeof globalThis & { sessionStorage?: Storage };
    return globalWithStorage.sessionStorage;
  } catch {
    return undefined;
  }
}

export interface SessionStoreOptions {
  /** Persist to `sessionStorage` in addition to memory. Defaults to `false`. */
  persist?: boolean;
}

/**
 * Holds the current `Session`. In-memory by default; when `persist: true`,
 * also mirrors to `sessionStorage` (guarded: swallows unavailability and
 * quota errors so this never throws in non-browser or restricted contexts).
 */
export class SessionStore {
  private memorySession: Session | null = null;
  private readonly persist: boolean;

  constructor(options: SessionStoreOptions = {}) {
    this.persist = options.persist ?? false;
  }

  get(): Session | null {
    if (this.persist) {
      const stored = this.readFromStorage();
      if (stored) return stored;
    }
    return this.memorySession;
  }

  set(session: Session): void {
    this.memorySession = session;
    if (this.persist) {
      this.writeToStorage(session);
    }
  }

  clear(): void {
    this.memorySession = null;
    if (this.persist) {
      this.clearStorage();
    }
  }

  private readFromStorage(): Session | null {
    const storage = getSessionStorage();
    if (!storage) return null;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      return isSession(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  private writeToStorage(session: Session): void {
    const storage = getSessionStorage();
    if (!storage) return;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(session));
    } catch {
      // Swallow quota-exceeded / disabled-storage errors: memory remains authoritative.
    }
  }

  private clearStorage(): void {
    const storage = getSessionStorage();
    if (!storage) return;
    try {
      storage.removeItem(STORAGE_KEY);
    } catch {
      // Swallow: nothing meaningful to do if storage removal itself fails.
    }
  }
}
