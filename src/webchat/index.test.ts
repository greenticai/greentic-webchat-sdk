import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GreenticSsoClient } from "../client.js";
import { GreenticSsoError } from "../errors.js";
import type { Identity } from "../types.js";

vi.mock("../client.js", () => ({
  createGreenticSso: vi.fn(),
}));

vi.mock("./chat.js", () => ({
  mintChatToken: vi.fn(),
}));

import { createGreenticSso } from "../client.js";
import { mintChatToken } from "./chat.js";
import { createGreenticWebchatSso } from "./index.js";

const createGreenticSsoMock = vi.mocked(createGreenticSso);
const mintChatTokenMock = vi.mocked(mintChatToken);

const identity: Identity = { sub: "user-1", email: undefined, name: undefined, verified: true };

const baseConfig = {
  tenant: "acme",
  clientId: "client-123",
  redirectUri: "https://app.acme.example/callback",
};

/** Builds a fake `GreenticSsoClient` whose `onIdentity` subscriber is capturable for tests. */
function makeFakeClient(overrides: Partial<GreenticSsoClient> = {}): {
  client: GreenticSsoClient;
  emitIdentity: (id: Identity | null) => void;
} {
  let subscriber: ((id: Identity | null) => void) | null = null;
  const client: GreenticSsoClient = {
    login: vi.fn(),
    logout: vi.fn(),
    getSession: vi.fn(() => null),
    onIdentity: vi.fn((cb: (id: Identity | null) => void) => {
      subscriber = cb;
      return () => {
        subscriber = null;
      };
    }),
    getAccessToken: vi.fn(),
    getIdToken: vi.fn(),
    isAuthenticated: vi.fn(() => false),
    ...overrides,
  };
  return { client, emitIdentity: (id: Identity | null) => subscriber?.(id) };
}

describe("createGreenticWebchatSso", () => {
  beforeEach(() => {
    createGreenticSsoMock.mockReset();
    mintChatTokenMock.mockReset();
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("composes a core client and exposes the full GreenticSsoClient surface plus getChatToken", () => {
    const { client } = makeFakeClient();
    createGreenticSsoMock.mockReturnValue(client);

    const webchatClient = createGreenticWebchatSso(baseConfig);

    expect(typeof webchatClient.login).toBe("function");
    expect(typeof webchatClient.logout).toBe("function");
    expect(typeof webchatClient.getSession).toBe("function");
    expect(typeof webchatClient.onIdentity).toBe("function");
    expect(typeof webchatClient.getAccessToken).toBe("function");
    expect(typeof webchatClient.getIdToken).toBe("function");
    expect(typeof webchatClient.isAuthenticated).toBe("function");
    expect(typeof webchatClient.getChatToken).toBe("function");
  });

  it("appends greentic.webchat to the default scope when building the underlying core client", () => {
    const { client } = makeFakeClient();
    createGreenticSsoMock.mockReturnValue(client);

    createGreenticWebchatSso(baseConfig);

    expect(createGreenticSsoMock).toHaveBeenCalledTimes(1);
    const [passedConfig] = createGreenticSsoMock.mock.calls[0] as [{ scope?: string }];
    expect(passedConfig.scope).toBe("openid profile email greentic.webchat");
  });

  it("appends greentic.webchat to an explicit custom scope", () => {
    const { client } = makeFakeClient();
    createGreenticSsoMock.mockReturnValue(client);

    createGreenticWebchatSso({ ...baseConfig, scope: "openid custom.scope" });

    const [passedConfig] = createGreenticSsoMock.mock.calls[0] as [{ scope?: string }];
    expect(passedConfig.scope).toBe("openid custom.scope greentic.webchat");
  });

  it("does not duplicate greentic.webchat when the caller's scope already includes it", () => {
    const { client } = makeFakeClient();
    createGreenticSsoMock.mockReturnValue(client);

    createGreenticWebchatSso({ ...baseConfig, scope: "openid custom.scope greentic.webchat" });

    const [passedConfig] = createGreenticSsoMock.mock.calls[0] as [{ scope?: string }];
    expect(passedConfig.scope).toBe("openid custom.scope greentic.webchat");
  });

  it("derives chatApiBase from the resolved issuer/tenant when not given explicitly", async () => {
    const { client } = makeFakeClient({ getAccessToken: vi.fn().mockResolvedValue("at-1") });
    createGreenticSsoMock.mockReturnValue(client);
    mintChatTokenMock.mockResolvedValue({ token: "dl-token-1", expiresIn: 1800 });

    const webchatClient = createGreenticWebchatSso(baseConfig);
    await webchatClient.getChatToken();

    expect(mintChatTokenMock).toHaveBeenCalledWith("https://acme.greentic-id.com/v1/messaging/webchat/acme", "at-1");
  });

  it("uses an explicit chatApiBase instead of deriving one", async () => {
    const { client } = makeFakeClient({ getAccessToken: vi.fn().mockResolvedValue("at-1") });
    createGreenticSsoMock.mockReturnValue(client);
    mintChatTokenMock.mockResolvedValue({ token: "dl-token-1", expiresIn: 1800 });

    const webchatClient = createGreenticWebchatSso({ ...baseConfig, chatApiBase: "https://chat.custom.example/webchat" });
    await webchatClient.getChatToken();

    expect(mintChatTokenMock).toHaveBeenCalledWith("https://chat.custom.example/webchat", "at-1");
  });

  describe("getChatToken", () => {
    it("propagates not_authenticated from the underlying client when there is no session", async () => {
      const { client } = makeFakeClient({
        getAccessToken: vi.fn().mockRejectedValue(new GreenticSsoError("not_authenticated")),
      });
      createGreenticSsoMock.mockReturnValue(client);

      const webchatClient = createGreenticWebchatSso(baseConfig);

      await expect(webchatClient.getChatToken()).rejects.toMatchObject({ code: "not_authenticated" });
      expect(mintChatTokenMock).not.toHaveBeenCalled();
    });

    it("mints once and caches: a second call within the comfortable margin does not re-mint", async () => {
      const { client } = makeFakeClient({ getAccessToken: vi.fn().mockResolvedValue("at-1") });
      createGreenticSsoMock.mockReturnValue(client);
      mintChatTokenMock.mockResolvedValue({ token: "dl-token-1", expiresIn: 1800 });

      const webchatClient = createGreenticWebchatSso(baseConfig);

      const first = await webchatClient.getChatToken();
      const second = await webchatClient.getChatToken();

      expect(first).toBe("dl-token-1");
      expect(second).toBe("dl-token-1");
      expect(mintChatTokenMock).toHaveBeenCalledTimes(1);
    });

    it("re-mints once the cached chat token no longer has comfortable margin", async () => {
      const { client } = makeFakeClient({ getAccessToken: vi.fn().mockResolvedValue("at-1") });
      createGreenticSsoMock.mockReturnValue(client);
      mintChatTokenMock
        .mockResolvedValueOnce({ token: "dl-token-1", expiresIn: 60 })
        .mockResolvedValueOnce({ token: "dl-token-2", expiresIn: 60 });

      const webchatClient = createGreenticWebchatSso(baseConfig);

      const first = await webchatClient.getChatToken();
      await vi.advanceTimersByTimeAsync(31_000);
      const second = await webchatClient.getChatToken();

      expect(first).toBe("dl-token-1");
      expect(second).toBe("dl-token-2");
      expect(mintChatTokenMock).toHaveBeenCalledTimes(2);
    });

    it("invalidates the cache when the underlying client's identity changes", async () => {
      const { client, emitIdentity } = makeFakeClient({ getAccessToken: vi.fn().mockResolvedValue("at-1") });
      createGreenticSsoMock.mockReturnValue(client);
      mintChatTokenMock
        .mockResolvedValueOnce({ token: "dl-token-1", expiresIn: 1800 })
        .mockResolvedValueOnce({ token: "dl-token-2", expiresIn: 1800 });

      const webchatClient = createGreenticWebchatSso(baseConfig);

      const first = await webchatClient.getChatToken();
      emitIdentity(identity);
      const second = await webchatClient.getChatToken();

      expect(first).toBe("dl-token-1");
      expect(second).toBe("dl-token-2");
      expect(mintChatTokenMock).toHaveBeenCalledTimes(2);
    });
  });
});
