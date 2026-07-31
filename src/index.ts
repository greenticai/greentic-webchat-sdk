/**
 * `@greentic/webchat-sso` public surface. See `docs/plan.md` for the frozen
 * API and `src/client.ts` for the orchestration this re-exports.
 */
export { createGreenticSso } from "./client.js";
export type { GreenticSsoClient } from "./client.js";
export { completeCallbackFromPopup } from "./callback.js";
export { GreenticSsoError } from "./errors.js";
export type { GreenticSsoConfig } from "./config.js";
export type { Identity, Session, TokenSet } from "./types.js";
