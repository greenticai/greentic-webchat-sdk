/**
 * `@greentic/sso/webchat` — the optional DirectLine webchat chat-token
 * binding on top of the general `@greentic/sso` core. Kept as a separate
 * build entry so the core stays zero-runtime-dependency and generic; only
 * apps that actually embed the Greentic webchat widget need to import this.
 */
import type { GreenticSsoClient } from "../client.js";
import { createGreenticSso } from "../client.js";
import type { GreenticSsoConfig } from "../config.js";
import { DEFAULT_SCOPE, resolveConfig } from "../config.js";
import { mintChatToken } from "./chat.js";

export { mintChatToken } from "./chat.js";
export type { ChatToken } from "./chat.js";

/** `GreenticSsoConfig` plus the webchat-specific chat token-mint API base. */
export interface GreenticWebchatSsoConfig extends GreenticSsoConfig {
  /** Chat token-mint API base. Defaults to `<resolved issuer>/v1/messaging/webchat/<tenant>`. */
  chatApiBase?: string;
}

/** A `GreenticSsoClient` with an added, cached DirectLine chat-token mint method. */
export interface GreenticWebchatSsoClient extends GreenticSsoClient {
  /** Mints (and caches) an identity-bound DirectLine chat token. */
  getChatToken(): Promise<string>;
}

/** Re-mint the cached chat token once its remaining lifetime drops below this margin. */
const CHAT_TOKEN_REFRESH_MARGIN_MS = 30_000;

const WEBCHAT_SCOPE = "greentic.webchat";

function isNonEmpty(value: string | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** Appends `greentic.webchat` to `scope` (default `DEFAULT_SCOPE` when absent) if not already present. */
function withWebchatScope(scope: string | undefined): string {
  const base = isNonEmpty(scope) ? scope : DEFAULT_SCOPE;
  const tokens = base.split(/\s+/).filter((s) => s.length > 0);
  if (tokens.includes(WEBCHAT_SCOPE)) {
    return tokens.join(" ");
  }
  return [...tokens, WEBCHAT_SCOPE].join(" ");
}

interface CachedChatToken {
  token: string;
  expiresAt: number;
}

/**
 * Builds a `GreenticSsoClient` (via `createGreenticSso`) with an added
 * `getChatToken()`: ensures the `greentic.webchat` scope is requested,
 * derives `chatApiBase` from the resolved issuer/tenant when not given
 * explicitly, and mints (caching with a 30s refresh margin) an
 * identity-bound DirectLine chat token on demand.
 */
export function createGreenticWebchatSso(config: GreenticWebchatSsoConfig): GreenticWebchatSsoClient {
  const scope = withWebchatScope(config.scope);
  const resolved = resolveConfig({ ...config, scope });
  const chatApiBase = isNonEmpty(config.chatApiBase)
    ? config.chatApiBase
    : `${resolved.issuer}/v1/messaging/webchat/${resolved.tenant}`;

  const client = createGreenticSso({ ...config, scope });

  let cachedChatToken: CachedChatToken | null = null;
  // The cached chat token is bound to a specific session: invalidate it on
  // every identity change (fresh login, or logout) so a stale token is never
  // served across sessions.
  client.onIdentity(() => {
    cachedChatToken = null;
  });

  async function getChatToken(): Promise<string> {
    const now = Date.now();
    if (cachedChatToken && cachedChatToken.expiresAt - now > CHAT_TOKEN_REFRESH_MARGIN_MS) {
      return cachedChatToken.token;
    }

    const accessToken = await client.getAccessToken();
    const minted = await mintChatToken(chatApiBase, accessToken);
    cachedChatToken = { token: minted.token, expiresAt: now + minted.expiresIn * 1000 };
    return minted.token;
  }

  return { ...client, getChatToken };
}
