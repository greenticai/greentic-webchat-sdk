import { describe, expect, it } from "vitest";
import { GreenticSsoError } from "./errors.js";
import { codeChallengeFromVerifier, generateCodeVerifier, randomUrlToken } from "./pkce.js";

const UNRESERVED_CHARSET_RE = /^[A-Za-z0-9\-._~]+$/;
const BASE64URL_RE = /^[A-Za-z0-9\-_]+$/;

function decodeBase64UrlByteLength(token: string): number {
  const normalized = token.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  return atob(padded).length;
}

describe("generateCodeVerifier", () => {
  it("defaults to a length within the RFC 7636 43-128 range", () => {
    const verifier = generateCodeVerifier();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(verifier.length).toBeLessThanOrEqual(128);
  });

  it("only uses the unreserved charset (ALPHA / DIGIT / - . _ ~)", () => {
    for (let i = 0; i < 20; i++) {
      const verifier = generateCodeVerifier();
      expect(verifier).toMatch(UNRESERVED_CHARSET_RE);
    }
  });

  it("honors an explicit length within bounds", () => {
    expect(generateCodeVerifier(43)).toHaveLength(43);
    expect(generateCodeVerifier(128)).toHaveLength(128);
    expect(generateCodeVerifier(96)).toHaveLength(96);
  });

  it("throws a typed error below the RFC minimum", () => {
    expect(() => generateCodeVerifier(42)).toThrow(GreenticSsoError);
    try {
      generateCodeVerifier(10);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GreenticSsoError);
      expect((err as GreenticSsoError).code).toBe("invalid_verifier_length");
    }
  });

  it("throws a typed error above the RFC maximum", () => {
    expect(() => generateCodeVerifier(129)).toThrow(GreenticSsoError);
  });

  it("produces distinct verifiers across many calls", () => {
    const verifiers = new Set(Array.from({ length: 500 }, () => generateCodeVerifier()));
    expect(verifiers.size).toBe(500);
  });
});

describe("codeChallengeFromVerifier", () => {
  it("matches the RFC 7636 Appendix B test vector", async () => {
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const challenge = await codeChallengeFromVerifier(verifier);
    expect(challenge).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("is deterministic for a given verifier", async () => {
    const verifier = generateCodeVerifier();
    const a = await codeChallengeFromVerifier(verifier);
    const b = await codeChallengeFromVerifier(verifier);
    expect(a).toBe(b);
  });

  it("produces a base64url string with no padding", async () => {
    const challenge = await codeChallengeFromVerifier(generateCodeVerifier());
    expect(challenge).toMatch(BASE64URL_RE);
  });
});

describe("randomUrlToken", () => {
  it("defaults to 16 random bytes, base64url-encoded", () => {
    const token = randomUrlToken();
    expect(token).toMatch(BASE64URL_RE);
    expect(decodeBase64UrlByteLength(token)).toBe(16);
  });

  it("honors an explicit byte length", () => {
    const token = randomUrlToken(32);
    expect(decodeBase64UrlByteLength(token)).toBe(32);
  });

  it("throws on a non-positive byte length", () => {
    expect(() => randomUrlToken(0)).toThrow(GreenticSsoError);
  });

  it("produces distinct tokens across many calls (state/nonce uniqueness)", () => {
    const tokens = new Set(Array.from({ length: 1000 }, () => randomUrlToken()));
    expect(tokens.size).toBe(1000);
  });
});
