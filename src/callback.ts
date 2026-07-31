/**
 * Runs on the redirect page loaded inside the popup after the issuer sends
 * the user back with `?code&state` (or `#code&state` / an `error`). Parses
 * those params and hands them back to the opener window via `postMessage`,
 * mirroring the `{type:'greentic-sso', ...}` shape `popup.ts` listens for.
 */

/** The subset of OAuth callback params this SDK understands. */
export interface CallbackParams {
  code?: string;
  state?: string;
  error?: string;
  errorDescription?: string;
}

function toParams(raw: string): URLSearchParams {
  const stripped = raw.startsWith("?") || raw.startsWith("#") ? raw.slice(1) : raw;
  return new URLSearchParams(stripped);
}

/**
 * Pure parser: extracts `code`/`state`/`error`/`error_description` from a
 * `location.search` string, falling back to a `location.hash` string when a
 * value is absent from `search` (some issuers return the fragment form).
 */
export function parseCallbackParams(search: string, hash: string): CallbackParams {
  const searchParams = toParams(search);
  const hashParams = toParams(hash);

  const pick = (name: string): string | undefined => {
    const fromSearch = searchParams.get(name);
    if (fromSearch !== null) return fromSearch;
    const fromHash = hashParams.get(name);
    return fromHash !== null ? fromHash : undefined;
  };

  const code = pick("code");
  const state = pick("state");
  const error = pick("error");
  const errorDescription = pick("error_description");

  const result: CallbackParams = {};
  if (code !== undefined) result.code = code;
  if (state !== undefined) result.state = state;
  if (error !== undefined) result.error = error;
  if (errorDescription !== undefined) result.errorDescription = errorDescription;
  return result;
}

/** Options for `completeCallbackFromPopup`. */
export interface CompleteCallbackOptions {
  /** Origin to target the `postMessage` at. Defaults to `window.location.origin`. */
  allowedOrigin?: string;
}

/** The minimal shape of `window.opener` this module needs. */
interface PostMessageTarget {
  postMessage: (message: unknown, targetOrigin: string) => void;
}

function getOpener(): PostMessageTarget | null {
  const opener = window.opener as PostMessageTarget | null | undefined;
  return opener ?? null;
}

/**
 * Completes the popup leg: parses the callback params off the current URL,
 * posts `{type:'greentic-sso', code, state}` (or `{type:'greentic-sso',
 * error, errorDescription, state}` when the issuer signaled an error) to
 * `window.opener`, then closes the popup. Never throws — if there is no
 * opener (e.g. the page was opened directly, not as a popup), posting is a
 * no-op and only the close attempt runs.
 *
 * Topology note on `targetOrigin`: this page is served from the OAuth
 * `redirect_uri` — the INTEGRATOR's own app origin (e.g.
 * `https://app.acme.com/gt-sso-callback`), NOT the issuer's origin. That
 * means this page and `window.opener` (the integrator app that launched the
 * popup via `openAuthPopup`) always share the same origin, so the default
 * `targetOrigin = window.location.origin` is correct and the message
 * delivers. Pass `opts.allowedOrigin` only to override that default.
 */
export function completeCallbackFromPopup(opts: CompleteCallbackOptions = {}): void {
  const { code, state, error, errorDescription } = parseCallbackParams(window.location.search, window.location.hash);
  const targetOrigin = opts.allowedOrigin ?? window.location.origin;
  const opener = getOpener();

  if (opener) {
    const message =
      error !== undefined ? { type: "greentic-sso", error, errorDescription, state } : { type: "greentic-sso", code, state };
    opener.postMessage(message, targetOrigin);
  }

  try {
    window.close();
  } catch {
    // window.close() can throw/no-op depending on environment (e.g. a tab
    // that wasn't opened via window.open()); this function must never throw.
  }
}
