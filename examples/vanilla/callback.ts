/**
 * Illustrative drop-in for the callback page served at `redirectUri`. Runs
 * inside the login popup; hands the OAuth `code`/`state` back to the opener
 * and closes the popup. See `examples/README.md` — not built by CI.
 */
import { completeCallbackFromPopup } from "@greentic/webchat-sso";

completeCallbackFromPopup();
