/**
 * Callback page for the local verification demo — served at the popup's
 * `redirectUri`. Hands the OAuth `code`/`state` back to the opener (the
 * `demo/index.html` app page) via `completeCallbackFromPopup()` and closes
 * the popup, mirroring real integrator usage.
 *
 * Demo-only debuggability on top of that: this page parses the incoming
 * params itself FIRST (independent of the SDK) and, when something looks
 * wrong — the issuer signaled an `error`, or there is no `window.opener` at
 * all (e.g. this page was opened directly rather than as a popup) — it does
 * NOT auto-close. Instead it renders the parsed params so a developer can
 * read `code`/`state`/`error`/`error_description` right here, with a manual
 * "Close" button. This is demo-only UX; it does not change any SDK
 * behavior — `completeCallbackFromPopup()` is still called unchanged in the
 * normal (opener present, no error) case.
 */
import { completeCallbackFromPopup } from "@greentic/sso";

interface ParsedCallbackParams {
  code?: string;
  state?: string;
  error?: string;
  errorDescription?: string;
}

function toParams(raw: string): URLSearchParams {
  const stripped = raw.startsWith("?") || raw.startsWith("#") ? raw.slice(1) : raw;
  return new URLSearchParams(stripped);
}

/** Parses `code`/`state`/`error`/`error_description` off the current URL's query, falling back to the hash. */
function parseCallbackParams(): ParsedCallbackParams {
  const searchParams = toParams(window.location.search);
  const hashParams = toParams(window.location.hash);

  const pick = (name: string): string | undefined => searchParams.get(name) ?? hashParams.get(name) ?? undefined;

  const result: ParsedCallbackParams = {};
  const code = pick("code");
  const state = pick("state");
  const error = pick("error");
  const errorDescription = pick("error_description");
  if (code !== undefined) result.code = code;
  if (state !== undefined) result.state = state;
  if (error !== undefined) result.error = error;
  if (errorDescription !== undefined) result.errorDescription = errorDescription;
  return result;
}

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`callback markup is missing #${id}`);
  return el as T;
}

const params = parseCallbackParams();
const hasOpener = window.opener !== null && window.opener !== undefined;

// Intentional demo-only diagnostic: makes the popup's own console show what it received.
console.log("[greentic-sso demo] callback params:", { ...params, hasOpener });

const shouldRenderInstead = params.error !== undefined || !hasOpener;

if (shouldRenderInstead) {
  const messageEl = byId<HTMLParagraphElement>("callback-message");
  const detailsEl = byId<HTMLDivElement>("callback-details");
  const paramsEl = byId<HTMLPreElement>("callback-params");
  const closeButton = byId<HTMLButtonElement>("callback-close-button");

  messageEl.textContent =
    params.error !== undefined
      ? "Sign-in did not complete — the issuer returned an error. Details below."
      : "No window.opener found — this page was not opened as a popup by the demo. Details below.";

  paramsEl.textContent = JSON.stringify(
    {
      code: params.code ?? "(absent)",
      state: params.state ?? "(absent)",
      error: params.error ?? "(absent)",
      errorDescription: params.errorDescription ?? "(absent)",
      hasOpener,
    },
    null,
    2,
  );
  detailsEl.style.display = "block";

  closeButton.addEventListener("click", () => {
    try {
      window.close();
    } catch {
      // Best-effort: nothing meaningful to do if closing the window fails
      // (e.g. the page wasn't opened via window.open()).
    }
  });
} else {
  completeCallbackFromPopup();
}
