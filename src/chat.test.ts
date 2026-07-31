import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mintChatToken } from "./chat.js";
import { resolveConfig } from "./config.js";
import { GreenticSsoError } from "./errors.js";

const cfg = resolveConfig({
  tenant: "acme",
  clientId: "client-123",
  redirectUri: "https://app.acme.example/callback",
});

describe("mintChatToken", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("POSTs to <chatApiBase>/token with the bearer + Accept headers and returns { token, expiresIn }", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ token: "dl-token-1", expires_in: 1800 }),
    });

    const result = await mintChatToken(cfg, "access-token-secret");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${cfg.chatApiBase}/token`);
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer access-token-secret");
    expect(headers.Accept).toBe("application/json");

    expect(result).toEqual({ token: "dl-token-1", expiresIn: 1800 });
  });

  it("throws a typed unauthorized error on 401", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });

    try {
      await mintChatToken(cfg, "access-token-secret");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GreenticSsoError);
      expect((err as GreenticSsoError).code).toBe("unauthorized");
    }
  });

  it("throws a typed chat_token_failed error on a non-401 non-2xx response", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });

    try {
      await mintChatToken(cfg, "access-token-secret");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GreenticSsoError);
      expect((err as GreenticSsoError).code).toBe("chat_token_failed");
    }
  });

  it("throws chat_token_failed when the response body is malformed (missing expires_in)", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ token: "dl-token-1" }),
    });

    await expect(mintChatToken(cfg, "access-token-secret")).rejects.toThrow(GreenticSsoError);
  });

  it("never includes the access token in a thrown error message (401 path)", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
    const secretToken = "super-secret-access-token-xyz";

    try {
      await mintChatToken(cfg, secretToken);
      expect.unreachable();
    } catch (err) {
      expect((err as GreenticSsoError).message).not.toContain(secretToken);
    }
  });

  it("never includes the access token or minted token in a thrown error message (malformed-body path)", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ token: "minted-token-should-not-leak" }),
    });
    const secretToken = "super-secret-access-token-xyz";

    try {
      await mintChatToken(cfg, secretToken);
      expect.unreachable();
    } catch (err) {
      const message = (err as GreenticSsoError).message;
      expect(message).not.toContain(secretToken);
      expect(message).not.toContain("minted-token-should-not-leak");
    }
  });
});
