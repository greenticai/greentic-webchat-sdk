import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GreenticSsoClient } from "../client.js";
import { GreenticSsoError } from "../errors.js";
import type { GreenticSsoConfig } from "../config.js";
import type { Identity, Session } from "../types.js";

vi.mock("../index.js", () => ({
  createGreenticSso: vi.fn(),
}));

import { createGreenticSso } from "../index.js";
import { useGreenticSso } from "./index.js";

const createGreenticSsoMock = vi.mocked(createGreenticSso);

const config: GreenticSsoConfig = {
  tenant: "acme",
  clientId: "client-123",
  redirectUri: "https://app.acme.example/callback",
};

const identity: Identity = { sub: "user-1", email: undefined, name: undefined, verified: true };

/** Builds a fake `GreenticSsoClient` whose `onIdentity` subscriber is capturable for tests. */
function makeFakeClient(overrides: Partial<GreenticSsoClient> = {}): {
  client: GreenticSsoClient;
  emitIdentity: (id: Identity | null) => void;
} {
  let subscriber: ((id: Identity | null) => void) | null = null;
  let session: Session | null = null;

  const client: GreenticSsoClient = {
    login: vi.fn(async () => {
      // Mirrors the real client: `notify()` only fires after real async work
      // (popup + token exchange), i.e. strictly after the caller's initial
      // synchronous act() flush — never in the same microtask turn as the
      // call itself.
      await Promise.resolve();
      session = { tokens: { accessToken: "at", idToken: "it", expiresIn: 3600, tokenType: "Bearer" }, identity, expiresAt: Date.now() + 3_600_000 };
      subscriber?.(identity);
      return identity;
    }),
    logout: vi.fn(async () => {
      await Promise.resolve();
      session = null;
      subscriber?.(null);
    }),
    getSession: vi.fn(() => session),
    onIdentity: vi.fn((cb: (id: Identity | null) => void) => {
      subscriber = cb;
      return () => {
        subscriber = null;
      };
    }),
    getAccessToken: vi.fn(async () => "access-token"),
    getIdToken: vi.fn(() => "id-token"),
    isAuthenticated: vi.fn(() => session !== null),
    ...overrides,
  };

  return {
    client,
    emitIdentity: (id: Identity | null) => subscriber?.(id),
  };
}

describe("useGreenticSso", () => {
  beforeEach(() => {
    createGreenticSsoMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the full hook shape", () => {
    const { client } = makeFakeClient();
    createGreenticSsoMock.mockReturnValue(client);

    const { result } = renderHook(() => useGreenticSso(config));

    expect(result.current.identity).toBeNull();
    expect(result.current.status).toBe("idle");
    expect(result.current.error).toBeNull();
    expect(result.current.isAuthenticated).toBe(false);
    expect(typeof result.current.login).toBe("function");
    expect(typeof result.current.logout).toBe("function");
    expect(typeof result.current.getAccessToken).toBe("function");
  });

  it("creates the client exactly once, even across re-renders", () => {
    const { client } = makeFakeClient();
    createGreenticSsoMock.mockReturnValue(client);

    const { rerender } = renderHook(() => useGreenticSso(config));
    rerender();
    rerender();

    expect(createGreenticSsoMock).toHaveBeenCalledTimes(1);
  });

  it("seeds initial state from client.getSession()", () => {
    const { client } = makeFakeClient();
    vi.mocked(client.getSession).mockReturnValue({
      tokens: { accessToken: "at", idToken: "it", expiresIn: 3600, tokenType: "Bearer" },
      identity,
      expiresAt: Date.now() + 3_600_000,
    });
    createGreenticSsoMock.mockReturnValue(client);

    const { result } = renderHook(() => useGreenticSso(config));

    expect(result.current.identity).toEqual(identity);
    expect(result.current.status).toBe("authenticated");
    expect(result.current.isAuthenticated).toBe(true);
  });

  it("re-renders when the client's onIdentity subscriber fires", () => {
    const { client, emitIdentity } = makeFakeClient();
    createGreenticSsoMock.mockReturnValue(client);

    const { result } = renderHook(() => useGreenticSso(config));
    expect(result.current.identity).toBeNull();

    act(() => {
      emitIdentity(identity);
    });

    expect(result.current.identity).toEqual(identity);
    expect(result.current.status).toBe("authenticated");
    expect(result.current.isAuthenticated).toBe(true);

    act(() => {
      emitIdentity(null);
    });

    expect(result.current.identity).toBeNull();
    expect(result.current.status).toBe("idle");
    expect(result.current.isAuthenticated).toBe(false);
  });

  it("unsubscribes on unmount", () => {
    const unsubscribe = vi.fn();
    const { client } = makeFakeClient({ onIdentity: vi.fn(() => unsubscribe) });
    createGreenticSsoMock.mockReturnValue(client);

    const { unmount } = renderHook(() => useGreenticSso(config));
    unmount();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("login sets status authenticating -> authenticated and populates identity", async () => {
    const { client } = makeFakeClient();
    createGreenticSsoMock.mockReturnValue(client);

    const { result } = renderHook(() => useGreenticSso(config));

    let loginPromise!: Promise<Identity>;
    act(() => {
      loginPromise = result.current.login();
    });
    expect(result.current.status).toBe("authenticating");

    await act(async () => {
      await loginPromise;
    });

    expect(result.current.status).toBe("authenticated");
    expect(result.current.identity).toEqual(identity);
    expect(result.current.error).toBeNull();
    expect(client.login).toHaveBeenCalledTimes(1);
  });

  it("a login rejection sets status 'error' and populates error", async () => {
    const loginError = new GreenticSsoError("popup_closed", "popup was closed");
    const { client } = makeFakeClient({ login: vi.fn().mockRejectedValue(loginError) });
    createGreenticSsoMock.mockReturnValue(client);

    const { result } = renderHook(() => useGreenticSso(config));

    await act(async () => {
      await expect(result.current.login()).rejects.toBe(loginError);
    });

    await waitFor(() => {
      expect(result.current.status).toBe("error");
    });
    expect(result.current.error).toBe(loginError);
    expect(result.current.identity).toBeNull();
  });

  it("logout clears identity via client.logout", async () => {
    const { client, emitIdentity } = makeFakeClient();
    createGreenticSsoMock.mockReturnValue(client);

    const { result } = renderHook(() => useGreenticSso(config));
    act(() => {
      emitIdentity(identity);
    });
    expect(result.current.status).toBe("authenticated");

    await act(async () => {
      await result.current.logout();
    });

    expect(client.logout).toHaveBeenCalledTimes(1);
    expect(result.current.identity).toBeNull();
    expect(result.current.status).toBe("idle");
  });

  it("getAccessToken passes through to the client", async () => {
    const { client } = makeFakeClient();
    createGreenticSsoMock.mockReturnValue(client);

    const { result } = renderHook(() => useGreenticSso(config));
    const token = await result.current.getAccessToken();

    expect(token).toBe("access-token");
    expect(client.getAccessToken).toHaveBeenCalledTimes(1);
  });
});
