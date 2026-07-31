import { GreenticSsoError } from "./errors.js";

/** Integrator-supplied configuration for the Greentic Webchat SSO SDK. */
export interface GreenticSsoConfig {
  /** Tenant slug, used to derive `issuer`/`chatApiBase` when not given explicitly. */
  tenant: string;
  /** OIDC issuer base URL. Defaults to `https://<tenant>.greentic-id.com`. */
  issuer?: string;
  /** OAuth public client_id registered for this integrator. */
  clientId: string;
  /** Exact-match registered redirect URI for the popup/redirect callback. */
  redirectUri: string;
  /** Chat token-mint API base. Defaults to `<issuer>/v1/messaging/webchat/<tenant>`. */
  chatApiBase?: string;
  /** OAuth scope string. Defaults to `"openid profile email greentic.webchat"`. */
  scope?: string;
  /** Persist the session to `sessionStorage`. Defaults to `false` (memory only). */
  persist?: boolean;
}

/** `GreenticSsoConfig` with every optional field resolved to its concrete value. */
export interface ResolvedConfig {
  tenant: string;
  issuer: string;
  clientId: string;
  redirectUri: string;
  chatApiBase: string;
  scope: string;
  persist: boolean;
}

export const DEFAULT_SCOPE = "openid profile email greentic.webchat";

function isNonEmpty(value: string | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function requireNonEmpty(value: string | undefined, field: string): string {
  if (!isNonEmpty(value)) {
    throw new GreenticSsoError(`missing_${field}`, `GreenticSsoConfig.${field} is required`);
  }
  return value;
}

/**
 * Validates a `GreenticSsoConfig` and fills in derived defaults
 * (issuer/chatApiBase/scope/persist).
 */
export function resolveConfig(config: GreenticSsoConfig): ResolvedConfig {
  const tenant = requireNonEmpty(config.tenant, "tenant");
  const clientId = requireNonEmpty(config.clientId, "clientId");
  const redirectUri = requireNonEmpty(config.redirectUri, "redirectUri");

  const issuer = isNonEmpty(config.issuer) ? config.issuer : `https://${tenant}.greentic-id.com`;

  const chatApiBase = isNonEmpty(config.chatApiBase)
    ? config.chatApiBase
    : `${issuer}/v1/messaging/webchat/${tenant}`;

  const scope = isNonEmpty(config.scope) ? config.scope : DEFAULT_SCOPE;
  const persist = config.persist ?? false;

  return { tenant, issuer, clientId, redirectUri, chatApiBase, scope, persist };
}
