import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveConfig } from "./config.js";
import { GreenticSsoError } from "./errors.js";
import { buildAuthorizeUrl, endSessionUrl, exchangeCode, refreshTokens } from "./oidc.js";

const cfg = resolveConfig({
  tenant: "acme",
  clientId: "client-123",
  redirectUri: "https://app.acme.example/callback",
});

describe("buildAuthorizeUrl", () => {
  it("targets <issuer>/oauth/authorize", () => {
    const url = new URL(
      buildAuthorizeUrl(cfg, { codeChallenge: "chal", state: "st", nonce: "nc" }),
    );
    expect(`${url.origin}${url.pathname}`).toBe("https://acme.greentic-id.com/oauth/authorize");
  });

  it("includes every required PKCE authorize param", () => {
    const url = new URL(
      buildAuthorizeUrl(cfg, { codeChallenge: "the-challenge", state: "the-state", nonce: "the-nonce" }),
    );
    const params = url.searchParams;
    expect(params.get("response_type")).toBe("code");
    expect(params.get("client_id")).toBe("client-123");
    expect(params.get("redirect_uri")).toBe("https://app.acme.example/callback");
    expect(params.get("scope")).toBe("openid profile email greentic.webchat");
    expect(params.get("code_challenge")).toBe("the-challenge");
    expect(params.get("code_challenge_method")).toBe("S256");
    expect(params.get("state")).toBe("the-state");
    expect(params.get("nonce")).toBe("the-nonce");
  });
});

describe("exchangeCode", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("POSTs the correct form-urlencoded body to <issuer>/oauth/token and parses the token set", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        access_token: "at-1",
        id_token: "idt-1",
        refresh_token: "rt-1",
        expires_in: 3600,
        token_type: "Bearer",
      }),
    });

    const tokens = await exchangeCode(cfg, { code: "auth-code", codeVerifier: "verifier-value" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://acme.greentic-id.com/oauth/token");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe(
      "application/x-www-form-urlencoded",
    );

    const body = new URLSearchParams(init.body as string);
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code")).toBe("auth-code");
    expect(body.get("redirect_uri")).toBe("https://app.acme.example/callback");
    expect(body.get("client_id")).toBe("client-123");
    expect(body.get("code_verifier")).toBe("verifier-value");

    expect(tokens).toEqual({
      accessToken: "at-1",
      idToken: "idt-1",
      refreshToken: "rt-1",
      expiresIn: 3600,
      tokenType: "Bearer",
    });
  });

  it("omits refreshToken when the response has no refresh_token", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        access_token: "at-1",
        id_token: "idt-1",
        expires_in: 3600,
        token_type: "Bearer",
      }),
    });

    const tokens = await exchangeCode(cfg, { code: "auth-code", codeVerifier: "verifier-value" });
    expect(tokens.refreshToken).toBeUndefined();
  });

  it("throws a typed error on a non-2xx response", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: "invalid_grant" }),
    });

    await expect(
      exchangeCode(cfg, { code: "bad-code", codeVerifier: "verifier-value" }),
    ).rejects.toThrow(GreenticSsoError);

    try {
      await exchangeCode(cfg, { code: "bad-code", codeVerifier: "verifier-value" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GreenticSsoError);
      expect((err as GreenticSsoError).code).toBe("token_exchange_failed");
    }
  });

  it("throws a typed error when the response body is malformed", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ access_token: "at-1" }), // missing id_token, expires_in, token_type
    });

    await expect(
      exchangeCode(cfg, { code: "auth-code", codeVerifier: "verifier-value" }),
    ).rejects.toThrow(GreenticSsoError);
  });

  it("throws a typed error when expires_in is a non-numeric string", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        access_token: "at-1",
        id_token: "idt-1",
        expires_in: "abc",
        token_type: "Bearer",
      }),
    });

    try {
      await exchangeCode(cfg, { code: "auth-code", codeVerifier: "verifier-value" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GreenticSsoError);
      expect((err as GreenticSsoError).code).toBe("token_exchange_failed");
    }
  });

  it("throws a typed error when expires_in is non-finite (Infinity/NaN would otherwise pass typeof number)", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        access_token: "at-1",
        id_token: "idt-1",
        expires_in: Infinity,
        token_type: "Bearer",
      }),
    });

    try {
      await exchangeCode(cfg, { code: "auth-code", codeVerifier: "verifier-value" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GreenticSsoError);
      expect((err as GreenticSsoError).code).toBe("token_exchange_failed");
    }
  });
});

describe("refreshTokens", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("POSTs grant_type=refresh_token + refresh_token + client_id to <issuer>/oauth/token and parses the token set", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        access_token: "at-2",
        id_token: "idt-2",
        refresh_token: "rt-2",
        expires_in: 3600,
        token_type: "Bearer",
      }),
    });

    const tokens = await refreshTokens(cfg, "rt-1");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://acme.greentic-id.com/oauth/token");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe(
      "application/x-www-form-urlencoded",
    );

    const body = new URLSearchParams(init.body as string);
    expect(body.get("grant_type")).toBe("refresh_token");
    expect(body.get("refresh_token")).toBe("rt-1");
    expect(body.get("client_id")).toBe("client-123");

    expect(tokens).toEqual({
      accessToken: "at-2",
      idToken: "idt-2",
      refreshToken: "rt-2",
      expiresIn: 3600,
      tokenType: "Bearer",
    });
  });

  it("throws a typed token_refresh_failed error on a non-2xx response", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: "invalid_grant" }),
    });

    try {
      await refreshTokens(cfg, "expired-refresh-token");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GreenticSsoError);
      expect((err as GreenticSsoError).code).toBe("token_refresh_failed");
    }
  });
});

describe("endSessionUrl", () => {
  it("targets <issuer>/oauth/logout with no params by default", () => {
    const url = new URL(endSessionUrl(cfg));
    expect(`${url.origin}${url.pathname}`).toBe("https://acme.greentic-id.com/oauth/logout");
    expect(url.searchParams.has("id_token_hint")).toBe(false);
    expect(url.searchParams.has("post_logout_redirect_uri")).toBe(false);
  });

  it("includes idTokenHint and postLogoutRedirectUri when given", () => {
    const url = new URL(
      endSessionUrl(cfg, {
        idTokenHint: "idt-1",
        postLogoutRedirectUri: "https://app.acme.example/logged-out",
      }),
    );
    expect(url.searchParams.get("id_token_hint")).toBe("idt-1");
    expect(url.searchParams.get("post_logout_redirect_uri")).toBe(
      "https://app.acme.example/logged-out",
    );
  });
});
