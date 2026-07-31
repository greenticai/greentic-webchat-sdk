import { describe, expect, it } from "vitest";
import { DEFAULT_SCOPE, resolveConfig } from "./config.js";
import { GreenticSsoError } from "./errors.js";

const BASE = {
  tenant: "acme",
  clientId: "client-123",
  redirectUri: "https://app.acme.example/callback",
};

describe("resolveConfig — derivation", () => {
  it("derives issuer from the platform subdomain when not given", () => {
    const resolved = resolveConfig(BASE);
    expect(resolved.issuer).toBe("https://acme.greentic-id.com");
  });

  it("derives chatApiBase from the (derived) issuer and tenant when not given", () => {
    const resolved = resolveConfig(BASE);
    expect(resolved.chatApiBase).toBe("https://acme.greentic-id.com/v1/messaging/webchat/acme");
  });

  it("defaults scope to the standard Greentic webchat scope string", () => {
    const resolved = resolveConfig(BASE);
    expect(resolved.scope).toBe(DEFAULT_SCOPE);
    expect(resolved.scope).toBe("openid profile email greentic.webchat");
  });

  it("defaults persist to false", () => {
    const resolved = resolveConfig(BASE);
    expect(resolved.persist).toBe(false);
  });

  it("keeps an explicit persist: true", () => {
    const resolved = resolveConfig({ ...BASE, persist: true });
    expect(resolved.persist).toBe(true);
  });
});

describe("resolveConfig — explicit overrides win", () => {
  it("uses an explicit issuer instead of deriving one", () => {
    const resolved = resolveConfig({ ...BASE, issuer: "https://custom.example" });
    expect(resolved.issuer).toBe("https://custom.example");
  });

  it("uses an explicit chatApiBase instead of deriving one, even with a custom issuer", () => {
    const resolved = resolveConfig({
      ...BASE,
      issuer: "https://custom.example",
      chatApiBase: "https://chat.custom.example/webchat",
    });
    expect(resolved.chatApiBase).toBe("https://chat.custom.example/webchat");
  });

  it("uses an explicit scope instead of the default", () => {
    const resolved = resolveConfig({ ...BASE, scope: "openid custom.scope" });
    expect(resolved.scope).toBe("openid custom.scope");
  });
});

describe("resolveConfig — required-field validation", () => {
  it("throws a typed error when tenant is missing", () => {
    expect(() => resolveConfig({ ...BASE, tenant: "" })).toThrow(GreenticSsoError);
    try {
      resolveConfig({ ...BASE, tenant: "" });
      expect.unreachable();
    } catch (err) {
      expect((err as GreenticSsoError).code).toBe("missing_tenant");
    }
  });

  it("throws a typed error when clientId is missing", () => {
    try {
      resolveConfig({ ...BASE, clientId: "" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GreenticSsoError);
      expect((err as GreenticSsoError).code).toBe("missing_clientId");
    }
  });

  it("throws a typed error when redirectUri is missing", () => {
    try {
      resolveConfig({ ...BASE, redirectUri: "" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GreenticSsoError);
      expect((err as GreenticSsoError).code).toBe("missing_redirectUri");
    }
  });

  it("treats a whitespace-only required field as missing", () => {
    try {
      resolveConfig({ ...BASE, tenant: "   " });
      expect.unreachable();
    } catch (err) {
      expect((err as GreenticSsoError).code).toBe("missing_tenant");
    }
  });

  it("throws a typed invalid_tenant error for a malformed tenant slug", () => {
    try {
      resolveConfig({ ...BASE, tenant: "acme/../evil.com" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GreenticSsoError);
      expect((err as GreenticSsoError).code).toBe("invalid_tenant");
    }
  });

  it("throws invalid_tenant for a tenant starting with a hyphen", () => {
    expect(() => resolveConfig({ ...BASE, tenant: "-acme" })).toThrow(GreenticSsoError);
  });

  it("throws invalid_tenant for a tenant ending with a hyphen", () => {
    try {
      resolveConfig({ ...BASE, tenant: "acme-" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GreenticSsoError);
      expect((err as GreenticSsoError).code).toBe("invalid_tenant");
    }
  });
});
