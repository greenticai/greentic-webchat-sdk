/**
 * Local end-to-end verification demo for `@greentic/sso`.
 *
 * This is NOT part of the published package (see `package.json`'s
 * `files: ["dist"]` — nothing under `demo/` is shipped). It exists purely
 * so a human can point the SDK's real `dist/` build at a dev tenant, sign
 * in, and SEE the decoded DirectLine chat-token claims (in particular
 * `verified: true`) without publishing anything to npm. It uses the
 * `@greentic/sso/webchat` binding (not the general core) specifically so
 * `getChatToken()` — and the decoded-claims verification it enables — is
 * still exercised end-to-end.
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
const chatTokenButton = byId<HTMLButtonElement>("chat-token-button");
const logoutButton = byId<HTMLButtonElement>("logout-button");

const statusEl = byId<HTMLDivElement>("status");
const identityOutput = byId<HTMLPreElement>("identity-output");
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
    throw new Error("chat token is not a JWT (missing payload segment)");
  }
  const claims: unknown = JSON.parse(base64UrlDecodeToString(payloadSegment));
  if (typeof claims !== "object" || claims === null) {
    throw new Error("chat token payload is not a JSON object");
  }
  return claims as Record<string, unknown>;
}

function formatClaimValue(value: unknown): string {
  if (value === undefined) return "(absent)";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function renderClaims(claims: Record<string, unknown>): void {
  claimsOutput.textContent = JSON.stringify(claims, null, 2);

  const verified = claims.verified === true;
  const exp = claims.exp;
  const expReadable =
    typeof exp === "number" && Number.isFinite(exp) ? new Date(exp * 1000).toLocaleString() : "(absent)";

  claimsSummary.innerHTML = "";
  const rows: Array<[string, string, boolean?]> = [
    ["verified", verified ? "true" : formatClaimValue(claims.verified), verified],
    ["sub", formatClaimValue(claims.sub)],
    ["email", formatClaimValue(claims.email)],
    ["idp", formatClaimValue(claims.idp)],
    ["exp", expReadable],
  ];

  for (const [label, value, isVerifiedRow] of rows) {
    const dt = document.createElement("div");
    dt.textContent = label;
    const dd = document.createElement("div");
    dd.textContent = value;
    if (isVerifiedRow !== undefined) {
      dd.className = isVerifiedRow ? "verified-true" : "verified-false";
    }
    claimsSummary.append(dt, dd);
  }
}

function clearClaims(): void {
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
    clearClaims();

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
    } catch (err) {
      setStatus(`Sign-in failed: ${describeError(err)}`, "error");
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
      renderClaims(claims);
      setStatus("Chat token minted and decoded.", "ok");
    } catch (err) {
      setStatus(`Get chat token failed: ${describeError(err)}`, "error");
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
      clearClaims();
      setStatus("Signed out.", "ok");
    } catch (err) {
      setStatus(`Sign-out failed: ${describeError(err)}`, "error");
    }
  })();
});

renderIdentity(null);
clearClaims();
