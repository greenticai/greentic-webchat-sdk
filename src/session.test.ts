import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GreenticSsoError } from "./errors.js";
import { decodeIdentity, decodeIdTokenPayload, isExpired, sessionFromTokens, SessionStore } from "./session.js";
import type { Session, TokenSet } from "./types.js";

/** base64url-encodes a JSON-serializable value using only browser built-ins (no Node deps). */
function base64UrlEncodeJson(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Hand-crafts an *unsigned* JWT (header.payload.signature) for test purposes only. */
function craftJwt(payload: Record<string, unknown>): string {
  const header = base64UrlEncodeJson({ alg: "none", typ: "JWT" });
  const body = base64UrlEncodeJson(payload);
  return `${header}.${body}.`;
}

describe("decodeIdentity", () => {
  it("decodes sub/email/name and verified: true from an explicit verified claim", () => {
    const jwt = craftJwt({ sub: "user-1", email: "a@example.com", name: "Alice", verified: true });
    expect(decodeIdentity(jwt)).toEqual({
      sub: "user-1",
      email: "a@example.com",
      name: "Alice",
      verified: true,
    });
  });

  it("falls back to email_verified when verified is absent", () => {
    const jwt = craftJwt({ sub: "user-2", email_verified: true });
    expect(decodeIdentity(jwt).verified).toBe(true);
  });

  it("defaults verified to false when neither claim is present", () => {
    const jwt = craftJwt({ sub: "user-3" });
    const identity = decodeIdentity(jwt);
    expect(identity.verified).toBe(false);
    expect(identity.email).toBeUndefined();
    expect(identity.name).toBeUndefined();
  });

  it("is false when the claim is explicitly false", () => {
    const jwt = craftJwt({ sub: "user-4", verified: false, email_verified: true });
    // explicit `verified` claim takes precedence over email_verified
    expect(decodeIdentity(jwt).verified).toBe(false);
  });

  it("fails closed (verified: false) for a non-boolean-truthy verified claim like the string \"true\"", () => {
    // A crafted/misbehaving issuer sending verified: "true" (string) must NOT
    // be treated as verified — only the strict boolean `true` counts.
    const jwt = craftJwt({ sub: "user-5", verified: "true" });
    expect(decodeIdentity(jwt).verified).toBe(false);
  });

  it("throws a typed error for a malformed token", () => {
    expect(() => decodeIdentity("not-a-jwt")).toThrow(GreenticSsoError);
    try {
      decodeIdentity("not-a-jwt");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GreenticSsoError);
      expect((err as GreenticSsoError).code).toBe("invalid_id_token");
    }
  });

  it("throws a typed error when sub is missing", () => {
    const jwt = craftJwt({ email: "a@example.com" });
    expect(() => decodeIdentity(jwt)).toThrow(GreenticSsoError);
  });
});

describe("decodeIdTokenPayload", () => {
  it("returns the raw JWT payload claims, including claims decodeIdentity does not surface (e.g. nonce)", () => {
    const jwt = craftJwt({ sub: "user-1", nonce: "nonce-value-123", aud: "client-123" });
    expect(decodeIdTokenPayload(jwt)).toEqual({ sub: "user-1", nonce: "nonce-value-123", aud: "client-123" });
  });

  it("throws the same typed error as decodeIdentity for a malformed token", () => {
    try {
      decodeIdTokenPayload("not-a-jwt");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GreenticSsoError);
      expect((err as GreenticSsoError).code).toBe("invalid_id_token");
    }
  });
});

describe("sessionFromTokens", () => {
  it("computes expiresAt from nowMs + expiresIn seconds and decodes identity", () => {
    const idToken = craftJwt({ sub: "user-1", verified: true });
    const tokens: TokenSet = { accessToken: "at", idToken, expiresIn: 3600, tokenType: "Bearer" };
    const session = sessionFromTokens(tokens, 1_000_000);
    expect(session.tokens).toBe(tokens);
    expect(session.identity).toEqual({ sub: "user-1", email: undefined, name: undefined, verified: true });
    expect(session.expiresAt).toBe(1_000_000 + 3600 * 1000);
  });
});

describe("isExpired", () => {
  const baseSession: Session = {
    tokens: { accessToken: "at", idToken: "idt", expiresIn: 3600, tokenType: "Bearer" },
    identity: { sub: "user-1", verified: true },
    expiresAt: 1000,
  };

  it("is not expired strictly before expiresAt", () => {
    expect(isExpired(baseSession, 999)).toBe(false);
  });

  it("is expired exactly at expiresAt (inclusive boundary)", () => {
    expect(isExpired(baseSession, 1000)).toBe(true);
  });

  it("is expired after expiresAt", () => {
    expect(isExpired(baseSession, 1001)).toBe(true);
  });

  it("applies skewMs to treat the window before expiry as expired", () => {
    expect(isExpired(baseSession, 950, 100)).toBe(true); // 950 >= 1000 - 100
    expect(isExpired(baseSession, 899, 100)).toBe(false); // 899 < 900
    expect(isExpired(baseSession, 900, 100)).toBe(true); // boundary
  });
});

describe("SessionStore", () => {
  const session: Session = {
    tokens: { accessToken: "at", idToken: "idt", expiresIn: 3600, tokenType: "Bearer" },
    identity: { sub: "user-1", verified: true },
    expiresAt: 1000,
  };

  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  it("defaults to memory-only and round-trips get/set/clear", () => {
    const store = new SessionStore();
    expect(store.get()).toBeNull();
    store.set(session);
    expect(store.get()).toEqual(session);
    store.clear();
    expect(store.get()).toBeNull();
  });

  it("does not touch sessionStorage when persist is false (default)", () => {
    const store = new SessionStore();
    store.set(session);
    expect(sessionStorage.length).toBe(0);
  });

  it("writes to sessionStorage when persist: true, visible to a fresh store instance", () => {
    const store = new SessionStore({ persist: true });
    store.set(session);
    expect(sessionStorage.length).toBeGreaterThan(0);

    const otherStore = new SessionStore({ persist: true });
    expect(otherStore.get()).toEqual(session);
  });

  it("clears sessionStorage on clear() when persist: true", () => {
    const store = new SessionStore({ persist: true });
    store.set(session);
    store.clear();
    expect(sessionStorage.length).toBe(0);
    expect(store.get()).toBeNull();
  });

  it("a persist: false store cannot see what a persist: true store wrote", () => {
    const persisted = new SessionStore({ persist: true });
    persisted.set(session);

    const memoryOnly = new SessionStore({ persist: false });
    expect(memoryOnly.get()).toBeNull();
  });
});
