import { GreenticSsoError } from "./errors.js";

/** Options for `openAuthPopup`. */
export interface OpenAuthPopupOptions {
  /** Origin (scheme+host+port) the completion `postMessage` must come from. */
  expectedOrigin: string;
  /** The `state` value that must match the popup's response (CSRF check). */
  expectedState: string;
  /** How long to wait for the popup to complete before rejecting `popup_timeout`. Defaults to 5 minutes. */
  timeoutMs?: number;
}

/** Result of a successful popup authorization round-trip. */
export interface AuthPopupResult {
  code: string;
  state: string;
}

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
const CLOSED_POLL_MS = 500;
const MESSAGE_TYPE = "greentic-sso";

/**
 * Opens a popup window at `url` and waits for the redirect-page counterpart
 * (`completeCallbackFromPopup`, running inside the popup after the issuer
 * redirects back) to `postMessage` the resulting `{ code, state }` back.
 *
 * Only accepts messages whose `event.origin === expectedOrigin` AND whose
 * `event.data?.type === 'greentic-sso'` — anything else (foreign origin,
 * unrelated message shape) is silently ignored, never accepted, so it can
 * never be mistaken for the real response. Mirrors the admin `ssoPopup.ts`
 * `postMessage {type:'greentic-sso'}` convention.
 */
export function openAuthPopup(url: string, opts: OpenAuthPopupOptions): Promise<AuthPopupResult> {
  const { expectedOrigin, expectedState, timeoutMs = DEFAULT_TIMEOUT_MS } = opts;

  return new Promise<AuthPopupResult>((resolve, reject) => {
    const popup = window.open(url, "greentic-sso", "width=480,height=640");
    if (!popup) {
      reject(new GreenticSsoError("popup_blocked", "window.open() returned null; the popup was likely blocked"));
      return;
    }

    let settled = false;

    const settle = (run: () => void): void => {
      if (settled) return;
      settled = true;
      window.removeEventListener("message", onMessage);
      clearInterval(closedPoll);
      clearTimeout(timeoutHandle);
      run();
    };

    function onMessage(event: MessageEvent): void {
      if (event.origin !== expectedOrigin) return;

      const data: unknown = event.data;
      if (typeof data !== "object" || data === null) return;
      const record = data as Record<string, unknown>;
      if (record.type !== MESSAGE_TYPE) return;

      // Validate `state` BEFORE branching on message shape (error vs. success):
      // a stale/replayed message — even a legitimate-looking OAuth error — from
      // the correct origin must never resolve/reject an unrelated in-flight call.
      if (typeof record.state !== "string" || record.state !== expectedState) {
        settle(() =>
          reject(new GreenticSsoError("state_mismatch", "Popup response state did not match the expected state")),
        );
        return;
      }

      if (typeof record.error === "string" && record.error.length > 0) {
        const errorCode = record.error;
        const errorDescription = typeof record.errorDescription === "string" ? record.errorDescription : undefined;
        settle(() => reject(new GreenticSsoError(errorCode, errorDescription)));
        return;
      }

      if (typeof record.code !== "string" || record.code.length === 0) {
        settle(() =>
          reject(new GreenticSsoError("popup_response_invalid", "Popup response was missing a valid code")),
        );
        return;
      }

      const code = record.code;
      const state = record.state;
      settle(() => resolve({ code, state }));
    }

    window.addEventListener("message", onMessage);

    const closedPoll = setInterval(() => {
      if (popup.closed) {
        settle(() =>
          reject(new GreenticSsoError("popup_closed", "The authentication popup was closed before completing")),
        );
      }
    }, CLOSED_POLL_MS);

    const timeoutHandle = setTimeout(() => {
      settle(() =>
        reject(new GreenticSsoError("popup_timeout", "Timed out waiting for the authentication popup to complete")),
      );
      try {
        popup.close();
      } catch {
        // Best-effort: nothing meaningful to do if closing the popup itself fails.
      }
    }, timeoutMs);
  });
}
