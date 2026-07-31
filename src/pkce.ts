import { GreenticSsoError } from "./errors.js";
import { base64UrlEncode } from "./internal/base64url.js";

/**
 * PKCE (RFC 7636) helpers for the public-client authorization-code flow,
 * plus general-purpose random URL-safe token generation for `state`/`nonce`.
 */

// RFC 7636 §4.1 unreserved charset: ALPHA / DIGIT / "-" / "." / "_" / "~"
const CODE_VERIFIER_CHARSET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";

const MIN_VERIFIER_LENGTH = 43;
const MAX_VERIFIER_LENGTH = 128;
const DEFAULT_VERIFIER_LENGTH = 64;

/**
 * Generates a cryptographically random PKCE code verifier per RFC 7636 §4.1:
 * 43-128 characters drawn from the unreserved charset, sourced from
 * `crypto.getRandomValues`.
 */
export function generateCodeVerifier(length: number = DEFAULT_VERIFIER_LENGTH): string {
  if (length < MIN_VERIFIER_LENGTH || length > MAX_VERIFIER_LENGTH) {
    throw new GreenticSsoError(
      "invalid_verifier_length",
      `code_verifier length must be between ${MIN_VERIFIER_LENGTH} and ${MAX_VERIFIER_LENGTH}, got ${length}`,
    );
  }

  const randomBytes = new Uint8Array(length);
  crypto.getRandomValues(randomBytes);

  let verifier = "";
  for (const byte of randomBytes) {
    verifier += CODE_VERIFIER_CHARSET.charAt(byte % CODE_VERIFIER_CHARSET.length);
  }
  return verifier;
}

/**
 * Derives the PKCE `code_challenge` (S256 method) from a `code_verifier`:
 * base64url(SHA-256(ASCII(verifier))), per RFC 7636 §4.2.
 */
export async function codeChallengeFromVerifier(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return base64UrlEncode(new Uint8Array(digest));
}

const DEFAULT_TOKEN_BYTE_LENGTH = 16;

/**
 * Generates a random URL-safe token (base64url of `byteLen` random bytes),
 * suitable for OAuth `state` (CSRF) and OIDC `nonce` (replay) values.
 */
export function randomUrlToken(byteLen: number = DEFAULT_TOKEN_BYTE_LENGTH): string {
  if (byteLen < 1) {
    throw new GreenticSsoError("invalid_token_length", `byteLen must be >= 1, got ${byteLen}`);
  }
  const randomBytes = new Uint8Array(byteLen);
  crypto.getRandomValues(randomBytes);
  return base64UrlEncode(randomBytes);
}
