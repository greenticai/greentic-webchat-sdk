/**
 * Typed error for all @greentic/webchat-sso failure modes.
 *
 * Every throw site in this SDK uses a stable, machine-checkable `code`
 * (e.g. `"missing_tenant"`, `"token_exchange_failed"`, `"invalid_id_token"`)
 * so integrators can branch on failure kind without parsing message text.
 */
export class GreenticSsoError extends Error {
  readonly code: string;

  constructor(code: string, message?: string) {
    super(message ?? code);
    this.name = "GreenticSsoError";
    this.code = code;
    // Restore the prototype chain (needed when compiling to targets/tools
    // that don't handle extending built-ins like Error correctly).
    Object.setPrototypeOf(this, GreenticSsoError.prototype);
  }
}
