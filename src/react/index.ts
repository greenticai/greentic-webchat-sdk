/**
 * `@greentic/sso/react` — the React wrapper around the framework-agnostic
 * core (`createGreenticSso`). This is a separate build entry so the core
 * stays zero-runtime-dependency; `react` is only imported here, and is an
 * optional peer dependency of the package. Webchat/DirectLine users should
 * call `createGreenticWebchatSso` from `@greentic/sso/webchat` (outside this
 * hook, or wrapped in their own hook) to get `getChatToken`.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createGreenticSso } from "../index.js";
import { GreenticSsoError } from "../errors.js";
import type { GreenticSsoClient } from "../client.js";
import type { GreenticSsoConfig } from "../config.js";
import type { Identity } from "../types.js";

export { GreenticSsoError } from "../errors.js";
export { createGreenticSso } from "../index.js";
export type { GreenticSsoClient } from "../client.js";
export type { GreenticSsoConfig } from "../config.js";
export type { Identity, Session, TokenSet } from "../types.js";

/** Lifecycle status surfaced by `useGreenticSso`. */
export type GreenticSsoStatus = "idle" | "authenticating" | "authenticated" | "error";

/** The value returned by `useGreenticSso`. */
export interface UseGreenticSsoResult {
  identity: Identity | null;
  status: GreenticSsoStatus;
  error: GreenticSsoError | null;
  /** Convenience derived from `status === 'authenticated'`. */
  isAuthenticated: boolean;
  /** Runs the popup PKCE login round-trip; sets `status`/`error` as it settles. */
  login: () => Promise<Identity>;
  /** Clears the session (and, optionally, ends the issuer session too). */
  logout: (opts?: { endSession?: boolean }) => Promise<void>;
  /** Returns a live access token, suitable as a bearer for any Greentic API. */
  getAccessToken: () => Promise<string>;
}

/** Normalizes a caught value into a `GreenticSsoError` without ever using `any`. */
function toSsoError(err: unknown): GreenticSsoError {
  if (err instanceof GreenticSsoError) return err;
  const message = err instanceof Error ? err.message : String(err);
  return new GreenticSsoError("unknown", message);
}

/**
 * React hook wrapping `createGreenticSso`.
 *
 * `config` must be stable/memoized by the caller (e.g. a module-level
 * constant, or `useMemo`): the client is created lazily on first render and
 * is NOT recreated on later renders even if `config` changes — subsequent
 * `config` values are ignored for the lifetime of the component.
 */
export function useGreenticSso(config: GreenticSsoConfig): UseGreenticSsoResult {
  const clientRef = useRef<GreenticSsoClient | null>(null);
  if (clientRef.current === null) {
    clientRef.current = createGreenticSso(config);
  }
  const client = clientRef.current;

  const [identity, setIdentity] = useState<Identity | null>(() => client.getSession()?.identity ?? null);
  const [status, setStatus] = useState<GreenticSsoStatus>(() => (client.getSession() ? "authenticated" : "idle"));
  const [error, setError] = useState<GreenticSsoError | null>(null);

  useEffect(() => {
    // Re-seed from the client in case a session was established between the
    // initial render's state initializer and this effect running.
    const seeded = client.getSession();
    setIdentity(seeded?.identity ?? null);
    setStatus(seeded ? "authenticated" : "idle");

    return client.onIdentity((id) => {
      setIdentity(id);
      setStatus(id ? "authenticated" : "idle");
    });
  }, [client]);

  const login = useCallback(async (): Promise<Identity> => {
    setStatus("authenticating");
    setError(null);
    try {
      const id = await client.login();
      setStatus("authenticated");
      return id;
    } catch (err) {
      const ssoError = toSsoError(err);
      setStatus("error");
      setError(ssoError);
      throw err;
    }
  }, [client]);

  const logout = useCallback(async (opts?: { endSession?: boolean }): Promise<void> => {
    setStatus("authenticating");
    setError(null);
    try {
      await client.logout(opts);
      // On success the `onIdentity` subscription above already flips
      // identity -> null and status -> 'idle'; nothing further to set here.
    } catch (err) {
      const ssoError = toSsoError(err);
      setStatus("error");
      setError(ssoError);
      throw err;
    }
  }, [client]);

  const getAccessToken = useCallback((): Promise<string> => client.getAccessToken(), [client]);

  return {
    identity,
    status,
    error,
    isAuthenticated: status === "authenticated",
    login,
    logout,
    getAccessToken,
  };
}
