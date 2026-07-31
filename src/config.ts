import { GreenticSsoError } from "./errors.js";

/** Integrator-supplied configuration for the Greentic SSO SDK. */
export interface GreenticSsoConfig {
  /** Tenant slug, used to derive `issuer` when not given explicitly. */
  tenant: string;
  /** OIDC issuer base URL. Defaults to `https://<tenant>.greentic-id.com`. */
  issuer?: string;
  /** OAuth public client_id registered for this integrator (the app's OWN client_id — not a fixed webchat client). */
  clientId: string;
  /** Exact-match registered redirect URI for the popup/redirect callback. */
  redirectUri: string;
  /** OAuth scope string. Defaults to `"openid profile email"`. */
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
  scope: string;
  persist: boolean;
}

export const DEFAULT_SCOPE = "openid profile email";

// DNS-label-shaped: 1-63 chars, alphanumeric start/end, alphanumeric/hyphen
// in between (no leading/trailing hyphen). Rejects values that would produce
// an invalid/unsafe `https://<tenant>.greentic-id.com` origin (e.g. empty
// labels, `..`, `/`, or a label DNS itself would reject).
const TENANT_PATTERN = /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;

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
 * (issuer/scope/persist).
 */
export function resolveConfig(config: GreenticSsoConfig): ResolvedConfig {
  const tenant = requireNonEmpty(config.tenant, "tenant");
  if (!TENANT_PATTERN.test(tenant)) {
    throw new GreenticSsoError(
      "invalid_tenant",
      `GreenticSsoConfig.tenant must match ${TENANT_PATTERN.source}, got ${JSON.stringify(tenant)}`,
    );
  }
  const clientId = requireNonEmpty(config.clientId, "clientId");
  const redirectUri = requireNonEmpty(config.redirectUri, "redirectUri");

  const issuer = isNonEmpty(config.issuer) ? config.issuer : `https://${tenant}.greentic-id.com`;

  const scope = isNonEmpty(config.scope) ? config.scope : DEFAULT_SCOPE;
  const persist = config.persist ?? false;

  return { tenant, issuer, clientId, redirectUri, scope, persist };
}
