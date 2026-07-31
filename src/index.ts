/**
 * `@greentic/sso` core public surface — general Greentic SSO (login,
 * identity, session, access/id tokens) usable by any browser app. See
 * `src/client.ts` for the orchestration this re-exports. The DirectLine
 * webchat chat-token binding lives at the separate `@greentic/sso/webchat`
 * entry (`src/webchat/index.ts`).
 */
export { createGreenticSso } from "./client.js";
export type { GreenticSsoClient } from "./client.js";
export { completeCallbackFromPopup } from "./callback.js";
export { GreenticSsoError } from "./errors.js";
export type { GreenticSsoConfig } from "./config.js";
export type { Identity, Session, TokenSet } from "./types.js";
