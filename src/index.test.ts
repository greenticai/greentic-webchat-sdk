import { describe, expect, it } from "vitest";
import { completeCallbackFromPopup, createGreenticSso, GreenticSsoError } from "./index.js";

describe("public surface", () => {
  it("exports GreenticSsoError as the errors.ts class", () => {
    const err = new GreenticSsoError("some_code");
    expect(err).toBeInstanceOf(GreenticSsoError);
    expect(err.code).toBe("some_code");
  });

  it("exports completeCallbackFromPopup as a function", () => {
    expect(typeof completeCallbackFromPopup).toBe("function");
  });

  it("createGreenticSso builds a client exposing the full GreenticSsoClient surface", () => {
    const client = createGreenticSso({
      tenant: "acme",
      clientId: "client-123",
      redirectUri: "https://app.acme.example/callback",
    });

    expect(typeof client.login).toBe("function");
    expect(typeof client.logout).toBe("function");
    expect(typeof client.getSession).toBe("function");
    expect(typeof client.onIdentity).toBe("function");
    expect(typeof client.getChatToken).toBe("function");
    expect(typeof client.isAuthenticated).toBe("function");

    expect(client.getSession()).toBeNull();
    expect(client.isAuthenticated()).toBe(false);
  });

  it("createGreenticSso still throws resolveConfig's typed errors on bad config", () => {
    expect(() =>
      // @ts-expect-error deliberately omitting a required field to assert the runtime throw
      createGreenticSso({ clientId: "client-123", redirectUri: "https://app.acme.example/callback" }),
    ).toThrow(GreenticSsoError);
  });
});
