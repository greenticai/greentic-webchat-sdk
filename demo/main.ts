/**
 * Local end-to-end verification demo for `@greentic/sso`.
 *
 * This is NOT part of the published package (see `package.json`'s
 * `files: ["dist"]` — nothing under `demo/` is shipped). It exists purely
 * so a human can point the SDK's real `dist/` build at a dev tenant, sign
 * in, and inspect BOTH the general SSO tokens (`getAccessToken()` /
 * `getIdToken()` — usable against any Greentic API) and the optional
 * webchat DirectLine chat-token binding (`getChatToken()`, in particular
 * its `verified: true` claim) — without publishing anything to npm. It
 * uses the `@greentic/sso/webchat` binding specifically because that
 * client exposes BOTH capabilities: `getAccessToken`/`getIdToken` (general)
 * plus `getChatToken` (webchat-optional).
 *
 * It also carries a Debug log panel to help diagnose a login that fails
 * with `popup_closed` — see `appendLog` call sites below and
 * `docs/reports/demo-update-report.md`.
 *
 * `demo/vite.config.ts` aliases `@greentic/sso`, `@greentic/sso/webchat`,
 * and `@greentic/sso/react` to `../dist/**` so this exercises the actual
 * build output, not `src/`.
 */
import { createGreenticWebchatSso } from "@greentic/sso/webchat";
import { GreenticSsoError } from "@greentic/sso";
import type { Identity } from "@greentic/sso";
import type { GreenticWebchatSsoClient, GreenticWebchatSsoConfig } from "@greentic/sso/webchat";

const STORAGE_KEY = "greentic-sso-demo-config";

interface DemoConfigForm {
  tenant: string;
  clientId: string;
  redirectUri: string;
  issuer: string;
  chatApiBase: string;
}

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`demo markup is missing #${id}`);
  return el as T;
}

const tenantInput = byId<HTMLInputElement>("cfg-tenant");
const clientIdInput = byId<HTMLInputElement>("cfg-clientId");
const redirectUriInput = byId<HTMLInputElement>("cfg-redirectUri");
const issuerInput = byId<HTMLInputElement>("cfg-issuer");
const chatApiBaseInput = byId<HTMLInputElement>("cfg-chatApiBase");

const loginButton = byId<HTMLButtonElement>("login-button");
const logoutButton = byId<HTMLButtonElement>("logout-button");
const accessTokenButton = byId<HTMLButtonElement>("access-token-button");
const chatTokenButton = byId<HTMLButtonElement>("chat-token-button");
const clearLogButton = byId<HTMLButtonElement>("clear-log-button");

const statusEl = byId<HTMLDivElement>("status");
const debugLogEl = byId<HTMLPreElement>("debug-log");
const identityOutput = byId<HTMLPreElement>("identity-output");

const accessClaimsSummary = byId<HTMLDivElement>("access-claims-summary");
const accessClaimsOutput = byId<HTMLPreElement>("access-claims-output");
const idClaimsSummary = byId<HTMLDivElement>("id-claims-summary");
const idClaimsOutput = byId<HTMLPreElement>("id-claims-output");

const claimsSummary = byId<HTMLDivElement>("claims-summary");
const claimsOutput = byId<HTMLPreElement>("claims-output");

function loadSavedConfig(): DemoConfigForm {
  const defaults: DemoConfigForm = {
    tenant: "",
    clientId: "",
    redirectUri: `${window.location.origin}/callback.html`,
    issuer: "",
    chatApiBase: "",
  };
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return defaults;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return defaults;
    const record = parsed as Record<string, unknown>;
    return {
      tenant: typeof record.tenant === "string" ? record.tenant : defaults.tenant,
      clientId: typeof record.clientId === "string" ? record.clientId : defaults.clientId,
      redirectUri: typeof record.redirectUri === "string" ? record.redirectUri : defaults.redirectUri,
      issuer: typeof record.issuer === "string" ? record.issuer : defaults.issuer,
      chatApiBase: typeof record.chatApiBase === "string" ? record.chatApiBase : defaults.chatApiBase,
    };
  } catch {
    return defaults;
  }
}

function readFormValues(): DemoConfigForm {
  return {
    tenant: tenantInput.value.trim(),
    clientId: clientIdInput.value.trim(),
    redirectUri: redirectUriInput.value.trim(),
    issuer: issuerInput.value.trim(),
    chatApiBase: chatApiBaseInput.value.trim(),
  };
}

function populateForm(config: DemoConfigForm): void {
  tenantInput.value = config.tenant;
  clientIdInput.value = config.clientId;
  redirectUriInput.value = config.redirectUri;
  issuerInput.value = config.issuer;
  chatApiBaseInput.value = config.chatApiBase;
}

function saveConfig(config: DemoConfigForm): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
}

populateForm(loadSavedConfig());

type StatusKind = "ok" | "error" | "empty";

function setStatus(message: string, kind: StatusKind): void {
  statusEl.textContent = message;
  statusEl.className = `status ${kind}`;
}

// --- Debug log -------------------------------------------------------------
//
// Appends timestamped lines to help diagnose a login that fails with
// `popup_closed` (popup closed before the redirect page could post the code
// back) or a foreign-origin/malformed message.

const logLines: string[] = [];

function appendLog(line: string): void {
  const timestamp = new Date().toISOString();
  logLines.push(`[${timestamp}] ${line}`);
  debugLogEl.textContent = logLines.join("\n");
}

clearLogButton.addEventListener("click", () => {
  logLines.length = 0;
  debugLogEl.textContent = "(empty)";
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

// Demo-side observer only — in ADDITION to the SDK's own `message` listener
// inside `openAuthPopup` (src/popup.ts). This never calls
// `stopPropagation`/`preventDefault` and never resolves/rejects anything; it
// just logs what arrives so a developer can see whether the popup ever
// reached the right origin and posted the expected `{type: 'greentic-sso'}`
// message. A `popup_closed` error with NO corresponding log line here means
// the popup was closed (by the user, or crashed) before posting anything at
// all; a log line with `originMatchesRedirectUri=false` means something is
// posting from the wrong origin (or the redirectUri config doesn't match
// what's actually registered/served).
window.addEventListener("message", (event: MessageEvent) => {
  const redirectOrigin = originOf(redirectUriInput.value.trim());
  const dataType = isRecord(event.data) && typeof event.data.type === "string" ? event.data.type : "(none)";
  const originMatches = redirectOrigin !== null && event.origin === redirectOrigin;
  appendLog(`message received: origin=${event.origin} data.type=${dataType} originMatchesRedirectUri=${originMatches}`);
});

function toGreenticConfig(form: DemoConfigForm): GreenticWebchatSsoConfig {
  const config: GreenticWebchatSsoConfig = {
    tenant: form.tenant,
    clientId: form.clientId,
    redirectUri: form.redirectUri,
  };
  if (form.issuer) config.issuer = form.issuer;
  if (form.chatApiBase) config.chatApiBase = form.chatApiBase;
  return config;
}

/** Mirrors `resolveConfig`'s issuer default (src/config.ts) for the debug log — the demo doesn't import SDK internals. */
function resolveIssuer(form: DemoConfigForm): string {
  return form.issuer.length > 0 ? form.issuer : `https://${form.tenant}.greentic-id.com`;
}

function describeError(err: unknown): string {
  if (err instanceof GreenticSsoError) return `${err.code}: ${err.message}`;
  if (err instanceof Error) return err.message;
  return String(err);
}

function renderIdentity(identity: Identity | null): void {
  identityOutput.textContent = identity ? JSON.stringify(identity, null, 2) : "not signed in";
}

function base64UrlDecodeToString(segment: string): string {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const paddingNeeded = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(paddingNeeded);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/** Decodes (without verifying) a JWT's payload segment into its raw claims. */
function decodeJwtClaims(jwt: string): Record<string, unknown> {
  const segments = jwt.split(".");
  const payloadSegment = segments[1];
  if (segments.length < 2 || !payloadSegment) {
    throw new Error("token is not a JWT (missing payload segment)");
  }
  const claims: unknown = JSON.parse(base64UrlDecodeToString(payloadSegment));
  if (typeof claims !== "object" || claims === null) {
    throw new Error("token payload is not a JSON object");
  }
  return claims as Record<string, unknown>;
}

function formatClaimValue(value: unknown): string {
  if (value === undefined) return "(absent)";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function formatExpClaim(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) ? new Date(value * 1000).toLocaleString() : "(absent)";
}

function renderSummaryRows(container: HTMLDivElement, rows: Array<[string, string, boolean?]>): void {
  container.innerHTML = "";
  for (const [label, value, isVerifiedRow] of rows) {
    const dt = document.createElement("div");
    dt.textContent = label;
    const dd = document.createElement("div");
    dd.textContent = value;
    if (isVerifiedRow !== undefined) {
      dd.className = isVerifiedRow ? "verified-true" : "verified-false";
    }
    container.append(dt, dd);
  }
}

/** Renders a general (access or id) token's claims: full JSON plus a sub/email/iss/aud/exp readout. */
function renderTokenClaims(summaryEl: HTMLDivElement, outputEl: HTMLPreElement, claims: Record<string, unknown>): void {
  outputEl.textContent = JSON.stringify(claims, null, 2);
  renderSummaryRows(summaryEl, [
    ["sub", formatClaimValue(claims.sub)],
    ["email", formatClaimValue(claims.email)],
    ["iss", formatClaimValue(claims.iss)],
    ["aud", formatClaimValue(claims.aud)],
    ["exp", formatExpClaim(claims.exp)],
  ]);
}

function clearTokenClaims(): void {
  accessClaimsOutput.textContent = "no access token minted yet";
  accessClaimsSummary.innerHTML = "";
  idClaimsOutput.textContent = "no id token decoded yet";
  idClaimsSummary.innerHTML = "";
}

/** Renders the DirectLine chat token's claims, with a prominent `verified` readout. */
function renderChatClaims(claims: Record<string, unknown>): void {
  claimsOutput.textContent = JSON.stringify(claims, null, 2);

  const verified = claims.verified === true;
  renderSummaryRows(claimsSummary, [
    ["verified", verified ? "true" : formatClaimValue(claims.verified), verified],
    ["sub", formatClaimValue(claims.sub)],
    ["email", formatClaimValue(claims.email)],
    ["idp", formatClaimValue(claims.idp)],
    ["exp", formatExpClaim(claims.exp)],
  ]);
}

function clearChatClaims(): void {
  claimsOutput.textContent = "no chat token minted yet";
  claimsSummary.innerHTML = "";
}

let client: GreenticWebchatSsoClient | null = null;
let unsubscribeIdentity: (() => void) | null = null;

loginButton.addEventListener("click", () => {
  void (async () => {
    const form = readFormValues();
    saveConfig(form);

    unsubscribeIdentity?.();
    unsubscribeIdentity = null;
    clearTokenClaims();
    clearChatClaims();

    const issuer = resolveIssuer(form);
    appendLog(
      `sign-in clicked: issuer=${issuer} clientId=${form.clientId || "(empty)"} redirectUri=${form.redirectUri || "(empty)"}`,
    );
    appendLog(
      `sign-in: popup will open ${issuer}/oauth/authorize?response_type=code&client_id=...&redirect_uri=...&scope=...&code_challenge=...&code_challenge_method=S256&state=...&nonce=... — code_challenge/state/nonce are generated fresh inside the SDK per login() call (open the popup's Network tab to see the exact request).`,
    );

    try {
      const config = toGreenticConfig(form);
      const newClient = createGreenticWebchatSso(config);
      client = newClient;
      unsubscribeIdentity = newClient.onIdentity((identity) => {
        renderIdentity(identity);
      });

      setStatus("Opening sign-in popup…", "empty");
      const identity = await newClient.login();
      renderIdentity(identity);
      setStatus("Signed in.", "ok");
      appendLog(`sign-in succeeded: sub=${identity.sub} verified=${String(identity.verified)}`);
    } catch (err) {
      setStatus(`Sign-in failed: ${describeError(err)}`, "error");
      if (err instanceof GreenticSsoError) {
        appendLog(`sign-in error: code=${err.code} message=${err.message}`);
        if (err.code === "popup_closed") {
          appendLog(
            "hint: popup closed before posting the code back — verify the popup reached your redirectUri origin " +
              "(open DevTools in the popup), that completeCallbackFromPopup ran there, and that the redirectUri is " +
              "registered byte-identical.",
          );
        }
      } else {
        appendLog(`sign-in error: ${describeError(err)}`);
      }
    }
  })();
});

accessTokenButton.addEventListener("click", () => {
  void (async () => {
    if (!client) {
      setStatus("Sign in first.", "error");
      return;
    }
    try {
      const accessToken = await client.getAccessToken();
      const idToken = client.getIdToken();
      const accessClaims = decodeJwtClaims(accessToken);
      const idClaims = decodeJwtClaims(idToken);
      renderTokenClaims(accessClaimsSummary, accessClaimsOutput, accessClaims);
      renderTokenClaims(idClaimsSummary, idClaimsOutput, idClaims);
      setStatus("Access token minted; access + id token claims decoded.", "ok");
      appendLog("get access token: decoded access token and id token claims");
    } catch (err) {
      setStatus(`Get access token failed: ${describeError(err)}`, "error");
      appendLog(`get access token error: ${describeError(err)}`);
    }
  })();
});

chatTokenButton.addEventListener("click", () => {
  void (async () => {
    if (!client) {
      setStatus("Sign in first.", "error");
      return;
    }
    try {
      const token = await client.getChatToken();
      const claims = decodeJwtClaims(token);
      renderChatClaims(claims);
      setStatus("Chat token minted and decoded.", "ok");
      appendLog("get chat token: minted and decoded DirectLine token claims");
    } catch (err) {
      setStatus(`Get chat token failed: ${describeError(err)}`, "error");
      appendLog(`get chat token error: ${describeError(err)}`);
    }
  })();
});

logoutButton.addEventListener("click", () => {
  void (async () => {
    if (!client) {
      setStatus("Not signed in.", "error");
      return;
    }
    try {
      await client.logout();
      clearTokenClaims();
      clearChatClaims();
      setStatus("Signed out.", "ok");
      appendLog("sign-out succeeded");
    } catch (err) {
      setStatus(`Sign-out failed: ${describeError(err)}`, "error");
      appendLog(`sign-out error: ${describeError(err)}`);
    }
  })();
});

renderIdentity(null);
clearTokenClaims();
clearChatClaims();
