import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGreenticSso } from "./client.js";
import { GreenticSsoError } from "./errors.js";
import type { GreenticSsoConfig } from "./config.js";
import type { TokenSet } from "./types.js";

vi.mock("./popup.js", () => ({
  openAuthPopup: vi.fn(),
}));

vi.mock("./chat.js", () => ({
  mintChatToken: vi.fn(),
}));

vi.mock("./oidc.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./oidc.js")>();
  return {
    ...actual,
    exchangeCode: vi.fn(),
    refreshTokens: vi.fn(),
  };
});

import { mintChatToken } from "./chat.js";
import { exchangeCode, refreshTokens } from "./oidc.js";
import { openAuthPopup } from "./popup.js";

const openAuthPopupMock = vi.mocked(openAuthPopup);
const exchangeCodeMock = vi.mocked(exchangeCode);
const refreshTokensMock = vi.mocked(refreshTokens);
const mintChatTokenMock = vi.mocked(mintChatToken);

const config: GreenticSsoConfig = {
  tenant: "acme",
  clientId: "client-123",
  redirectUri: "https://app.acme.example/callback",
};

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

/**
 * Wires openAuthPopup + exchangeCode so a full login() round-trip succeeds,
 * capturing the real nonce embedded by client.ts in the authorize URL so the
 * crafted id_token's `nonce` claim matches it (nonce-replay defense passes).
 */
function stubHappyPathLogin(opts: {
  sub?: string;
  expiresIn?: number;
  refreshToken?: string;
  idTokenExtraClaims?: Record<string, unknown>;
  nonceOverride?: string | "OMIT";
} = {}): void {
  let capturedNonce = "";
  openAuthPopupMock.mockImplementation(async (url: string, popupOpts: { expectedState: string }) => {
    capturedNonce = new URL(url).searchParams.get("nonce") ?? "";
    return { code: "auth-code-1", state: popupOpts.expectedState };
  });

  exchangeCodeMock.mockImplementation(async () => {
    const nonceClaim =
      opts.nonceOverride === "OMIT" ? {} : { nonce: opts.nonceOverride ?? capturedNonce };
    const idToken = craftJwt({
      sub: opts.sub ?? "user-1",
      verified: true,
      ...nonceClaim,
      ...opts.idTokenExtraClaims,
    });
    const tokens: TokenSet = {
      accessToken: "at-1",
      idToken,
      expiresIn: opts.expiresIn ?? 3600,
      tokenType: "Bearer",
    };
    if (opts.refreshToken) tokens.refreshToken = opts.refreshToken;
    return tokens;
  });
}

describe("createGreenticSso", () => {
  beforeEach(() => {
    openAuthPopupMock.mockReset();
    exchangeCodeMock.mockReset();
    refreshTokensMock.mockReset();
    mintChatTokenMock.mockReset();
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("login", () => {
    it("full happy path: sets the session, fires onIdentity, and returns the identity", async () => {
      stubHappyPathLogin({ sub: "user-1" });
      const client = createGreenticSso(config);

      const onIdentitySpy = vi.fn();
      client.onIdentity(onIdentitySpy);

      const identity = await client.login();

      expect(identity).toEqual({ sub: "user-1", email: undefined, name: undefined, verified: true });
      expect(client.getSession()?.identity).toEqual(identity);
      expect(client.isAuthenticated()).toBe(true);
      expect(onIdentitySpy).toHaveBeenCalledWith(identity);
    });

    it("calls openAuthPopup with expectedOrigin === new URL(redirectUri).origin (NOT the issuer origin)", async () => {
      stubHappyPathLogin();
      const client = createGreenticSso(config);
      await client.login();

      expect(openAuthPopupMock).toHaveBeenCalledTimes(1);
      const [, opts] = openAuthPopupMock.mock.calls[0] as [string, { expectedOrigin: string }];
      expect(opts.expectedOrigin).toBe("https://app.acme.example");
      expect(opts.expectedOrigin).not.toBe("https://acme.greentic-id.com");
    });

    it("succeeds when the id_token nonce matches the one sent in the authorize request", async () => {
      stubHappyPathLogin();
      const client = createGreenticSso(config);
      await expect(client.login()).resolves.toBeDefined();
    });

    it("rejects with nonce_mismatch (and does not establish a session) when the id_token has no nonce claim", async () => {
      stubHappyPathLogin({ nonceOverride: "OMIT" });
      const client = createGreenticSso(config);

      const onIdentitySpy = vi.fn();
      client.onIdentity(onIdentitySpy);

      await expect(client.login()).rejects.toMatchObject({ code: "nonce_mismatch" });
      expect(client.getSession()).toBeNull();
      expect(onIdentitySpy).not.toHaveBeenCalled();
    });

    it("rejects with nonce_mismatch (and does not establish a session) when the id_token nonce is wrong", async () => {
      stubHappyPathLogin({ nonceOverride: "some-other-nonce-entirely" });
      const client = createGreenticSso(config);

      const onIdentitySpy = vi.fn();
      client.onIdentity(onIdentitySpy);

      await expect(client.login()).rejects.toMatchObject({ code: "nonce_mismatch" });
      expect(client.getSession()).toBeNull();
      expect(onIdentitySpy).not.toHaveBeenCalled();
    });

    it("propagates a GreenticSsoError when the popup rejects (e.g. closed) and establishes no session", async () => {
      openAuthPopupMock.mockRejectedValue(new GreenticSsoError("popup_closed"));
      const client = createGreenticSso(config);

      const onIdentitySpy = vi.fn();
      client.onIdentity(onIdentitySpy);

      await expect(client.login()).rejects.toMatchObject({ code: "popup_closed" });
      expect(client.getSession()).toBeNull();
      expect(exchangeCodeMock).not.toHaveBeenCalled();
      expect(onIdentitySpy).not.toHaveBeenCalled();
    });
  });

  describe("getSession / isAuthenticated", () => {
    it("getSession is null and isAuthenticated is false before login", () => {
      const client = createGreenticSso(config);
      expect(client.getSession()).toBeNull();
      expect(client.isAuthenticated()).toBe(false);
    });

    it("isAuthenticated becomes false once the session expires", async () => {
      stubHappyPathLogin({ expiresIn: 60 });
      const client = createGreenticSso(config);
      await client.login();
      expect(client.isAuthenticated()).toBe(true);

      await vi.advanceTimersByTimeAsync(60_001);
      expect(client.isAuthenticated()).toBe(false);
    });
  });

  describe("onIdentity", () => {
    it("a throwing subscriber does not prevent other subscribers from being notified, nor make login() reject", async () => {
      stubHappyPathLogin();
      const client = createGreenticSso(config);

      const throwing = vi.fn(() => {
        throw new Error("boom");
      });
      const wellBehaved = vi.fn();
      client.onIdentity(throwing);
      client.onIdentity(wellBehaved);

      await expect(client.login()).resolves.toBeDefined();

      expect(throwing).toHaveBeenCalledTimes(1);
      expect(wellBehaved).toHaveBeenCalledTimes(1);
      expect(client.getSession()).not.toBeNull();
    });

    it("unsubscribe stops further notifications", async () => {
      stubHappyPathLogin();
      const client = createGreenticSso(config);
      const spy = vi.fn();
      const unsubscribe = client.onIdentity(spy);

      await client.login();
      expect(spy).toHaveBeenCalledTimes(1);

      unsubscribe();
      await client.logout();
      expect(spy).toHaveBeenCalledTimes(1);
    });
  });

  describe("logout", () => {
    it("clears the session and fires onIdentity(null)", async () => {
      stubHappyPathLogin();
      const client = createGreenticSso(config);
      const spy = vi.fn();
      client.onIdentity(spy);

      await client.login();
      await client.logout();

      expect(client.getSession()).toBeNull();
      expect(client.isAuthenticated()).toBe(false);
      expect(spy).toHaveBeenLastCalledWith(null);
    });

    it("with endSession: true, navigates to the end_session URL built from the current id_token + redirectUri", async () => {
      stubHappyPathLogin();
      const client = createGreenticSso(config);
      await client.login();

      const idToken = client.getSession()?.tokens.idToken;

      const fakeLocation = { href: "" };
      const originalLocation = Object.getOwnPropertyDescriptor(window, "location");
      Object.defineProperty(window, "location", { writable: true, configurable: true, value: fakeLocation });

      try {
        await client.logout({ endSession: true });
        const url = new URL(fakeLocation.href);
        expect(`${url.origin}${url.pathname}`).toBe("https://acme.greentic-id.com/oauth/logout");
        expect(url.searchParams.get("id_token_hint")).toBe(idToken);
        expect(url.searchParams.get("post_logout_redirect_uri")).toBe(config.redirectUri);
      } finally {
        if (originalLocation) Object.defineProperty(window, "location", originalLocation);
      }
    });

    it("without endSession, does not touch window.location", async () => {
      stubHappyPathLogin();
      const client = createGreenticSso(config);
      await client.login();

      const hrefBefore = window.location.href;
      await client.logout();
      expect(window.location.href).toBe(hrefBefore);
    });
  });

  describe("getChatToken", () => {
    it("rejects with not_authenticated when there is no session", async () => {
      const client = createGreenticSso(config);
      await expect(client.getChatToken()).rejects.toMatchObject({ code: "not_authenticated" });
      expect(mintChatTokenMock).not.toHaveBeenCalled();
    });

    it("mints once and caches: a second call within the comfortable margin does not re-mint", async () => {
      stubHappyPathLogin({ expiresIn: 3600 });
      mintChatTokenMock.mockResolvedValue({ token: "dl-token-1", expiresIn: 1800 });

      const client = createGreenticSso(config);
      await client.login();

      const first = await client.getChatToken();
      const second = await client.getChatToken();

      expect(first).toBe("dl-token-1");
      expect(second).toBe("dl-token-1");
      expect(mintChatTokenMock).toHaveBeenCalledTimes(1);
      expect(mintChatTokenMock).toHaveBeenCalledWith(expect.anything(), "at-1");
    });

    it("re-mints once the cached chat token no longer has comfortable margin", async () => {
      stubHappyPathLogin({ expiresIn: 3600 });
      mintChatTokenMock
        .mockResolvedValueOnce({ token: "dl-token-1", expiresIn: 60 })
        .mockResolvedValueOnce({ token: "dl-token-2", expiresIn: 60 });

      const client = createGreenticSso(config);
      await client.login();

      const first = await client.getChatToken();
      // 60s token, 30s margin: advance past the 30s comfortable window but
      // well short of the 3600s OIDC session expiry.
      await vi.advanceTimersByTimeAsync(31_000);
      const second = await client.getChatToken();

      expect(first).toBe("dl-token-1");
      expect(second).toBe("dl-token-2");
      expect(mintChatTokenMock).toHaveBeenCalledTimes(2);
    });

    it("rejects with session_expired when the OIDC session is expired and there is no refresh_token", async () => {
      stubHappyPathLogin({ expiresIn: 60 }); // no refreshToken
      const client = createGreenticSso(config);
      await client.login();

      await vi.advanceTimersByTimeAsync(60_001);

      await expect(client.getChatToken()).rejects.toMatchObject({ code: "session_expired" });
      expect(refreshTokensMock).not.toHaveBeenCalled();
      expect(mintChatTokenMock).not.toHaveBeenCalled();
    });

    it("refreshes an expired OIDC session via refreshTokens before minting, when a refresh_token is present", async () => {
      stubHappyPathLogin({ expiresIn: 60, refreshToken: "rt-1" });
      const client = createGreenticSso(config);
      await client.login();

      await vi.advanceTimersByTimeAsync(60_001);

      const refreshedIdToken = craftJwt({ sub: "user-1", verified: true });
      refreshTokensMock.mockResolvedValue({
        accessToken: "at-2",
        idToken: refreshedIdToken,
        expiresIn: 3600,
        tokenType: "Bearer",
      });
      mintChatTokenMock.mockResolvedValue({ token: "dl-token-fresh", expiresIn: 1800 });

      const token = await client.getChatToken();

      expect(refreshTokensMock).toHaveBeenCalledWith(expect.anything(), "rt-1");
      expect(mintChatTokenMock).toHaveBeenCalledWith(expect.anything(), "at-2");
      expect(token).toBe("dl-token-fresh");
      expect(client.getSession()?.tokens.accessToken).toBe("at-2");
      expect(client.isAuthenticated()).toBe(true);
    });
  });
});
