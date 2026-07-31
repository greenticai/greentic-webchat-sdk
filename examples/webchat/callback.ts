/**
 * Illustrative drop-in for the callback page served at `redirectUri`. Runs
 * inside the login popup; hands the OAuth `code`/`state` back to the opener
 * and closes the popup. See `examples/README.md` — not built by CI.
 *
 * `completeCallbackFromPopup` is a core (`@greentic/sso`) function — the
 * callback page is the same whether the app page uses the general core or
 * the webchat binding, since the popup round trip itself is not
 * webchat-specific.
 */
import { completeCallbackFromPopup } from "@greentic/sso";

completeCallbackFromPopup();
