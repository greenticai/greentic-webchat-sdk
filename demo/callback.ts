/**
 * Callback page for the local verification demo — served at the popup's
 * `redirectUri`. Hands the OAuth `code`/`state` back to the opener (the
 * `demo/index.html` app page) and closes the popup.
 */
import { completeCallbackFromPopup } from "@greentic/webchat-sso";

completeCallbackFromPopup();
