import type { ResolvedConfig } from "./config.js";
import { GreenticSsoError } from "./errors.js";

/** An identity-bound DirectLine chat token, minted from a Greentic OIDC access token. */
export interface ChatToken {
  token: string;
  expiresIn: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseChatToken(data: unknown): ChatToken {
  if (!isRecord(data)) {
    throw new GreenticSsoError("chat_token_failed", "Chat token response was not a JSON object");
  }

  const { token, expires_in: expiresIn } = data;

  if (typeof token !== "string" || token.length === 0) {
    throw new GreenticSsoError("chat_token_failed", "Chat token response missing token");
  }
  if (typeof expiresIn !== "number" || !Number.isFinite(expiresIn)) {
    throw new GreenticSsoError("chat_token_failed", "Chat token response missing or invalid expires_in");
  }

  return { token, expiresIn };
}

/**
 * Mints an identity-bound DirectLine chat token by POSTing the caller's
 * OIDC access token to `<chatApiBase>/token` (the Part-A verified-mint
 * contract). Never includes `accessToken` or the minted token in any thrown
 * error message — only stable, machine-checkable error codes.
 */
export async function mintChatToken(cfg: ResolvedConfig, accessToken: string): Promise<ChatToken> {
  const response = await fetch(`${cfg.chatApiBase}/token`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });

  if (response.status === 401) {
    throw new GreenticSsoError("unauthorized", "Chat token mint rejected the access token (401)");
  }
  if (!response.ok) {
    throw new GreenticSsoError("chat_token_failed", `Chat token mint failed with HTTP ${response.status}`);
  }

  const data: unknown = await response.json();
  return parseChatToken(data);
}
