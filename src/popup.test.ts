import { afterEach, describe, expect, it, vi } from "vitest";
import { GreenticSsoError } from "./errors.js";
import { openAuthPopup } from "./popup.js";

interface FakePopup {
  closed: boolean;
  close: () => void;
}

function makeFakePopup(): FakePopup {
  return { closed: false, close: vi.fn() };
}

function dispatchSsoMessage(origin: string, data: unknown): void {
  window.dispatchEvent(new MessageEvent("message", { origin, data }));
}

const ISSUER_ORIGIN = "https://acme.greentic-id.com";

describe("openAuthPopup", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("resolves with { code, state } on a well-formed message from the expected origin with matching state", async () => {
    vi.spyOn(window, "open").mockReturnValue(makeFakePopup() as unknown as Window);

    const promise = openAuthPopup("https://acme.greentic-id.com/oauth/authorize", {
      expectedOrigin: ISSUER_ORIGIN,
      expectedState: "state-123",
    });

    dispatchSsoMessage(ISSUER_ORIGIN, { type: "greentic-sso", code: "code-abc", state: "state-123" });

    await expect(promise).resolves.toEqual({ code: "code-abc", state: "state-123" });
  });

  it("ignores a message from a foreign origin (not accepted) and still resolves from the real one", async () => {
    vi.spyOn(window, "open").mockReturnValue(makeFakePopup() as unknown as Window);

    const promise = openAuthPopup("https://acme.greentic-id.com/oauth/authorize", {
      expectedOrigin: ISSUER_ORIGIN,
      expectedState: "state-123",
    });

    // A message from an attacker-controlled origin, correct shape and state,
    // must be ignored outright — never accepted as the real response.
    dispatchSsoMessage("https://evil.example", { type: "greentic-sso", code: "stolen-code", state: "state-123" });
    dispatchSsoMessage(ISSUER_ORIGIN, { type: "greentic-sso", code: "code-abc", state: "state-123" });

    await expect(promise).resolves.toEqual({ code: "code-abc", state: "state-123" });
  });

  it("ignores messages missing the greentic-sso type marker", async () => {
    vi.spyOn(window, "open").mockReturnValue(makeFakePopup() as unknown as Window);

    const promise = openAuthPopup("https://acme.greentic-id.com/oauth/authorize", {
      expectedOrigin: ISSUER_ORIGIN,
      expectedState: "state-123",
    });

    dispatchSsoMessage(ISSUER_ORIGIN, { code: "code-abc", state: "state-123" });
    dispatchSsoMessage(ISSUER_ORIGIN, { type: "greentic-sso", code: "code-abc", state: "state-123" });

    await expect(promise).resolves.toEqual({ code: "code-abc", state: "state-123" });
  });

  it("rejects with a state_mismatch GreenticSsoError when the message state does not match", async () => {
    vi.spyOn(window, "open").mockReturnValue(makeFakePopup() as unknown as Window);

    const promise = openAuthPopup("https://acme.greentic-id.com/oauth/authorize", {
      expectedOrigin: ISSUER_ORIGIN,
      expectedState: "state-123",
    });
    promise.catch(() => {});

    dispatchSsoMessage(ISSUER_ORIGIN, { type: "greentic-sso", code: "code-abc", state: "wrong-state" });

    await expect(promise).rejects.toMatchObject({ code: "state_mismatch" });
  });

  it("rejects with the OAuth error when origin+state are correct and an error is reported", async () => {
    vi.spyOn(window, "open").mockReturnValue(makeFakePopup() as unknown as Window);

    const promise = openAuthPopup("https://acme.greentic-id.com/oauth/authorize", {
      expectedOrigin: ISSUER_ORIGIN,
      expectedState: "state-123",
    });
    promise.catch(() => {});

    dispatchSsoMessage(ISSUER_ORIGIN, {
      type: "greentic-sso",
      state: "state-123",
      error: "access_denied",
      errorDescription: "User declined",
    });

    await expect(promise).rejects.toMatchObject({ code: "access_denied", message: "User declined" });
  });

  it("rejects with state_mismatch (not the OAuth error) when an error message has the wrong state", async () => {
    vi.spyOn(window, "open").mockReturnValue(makeFakePopup() as unknown as Window);

    const promise = openAuthPopup("https://acme.greentic-id.com/oauth/authorize", {
      expectedOrigin: ISSUER_ORIGIN,
      expectedState: "state-123",
    });
    promise.catch(() => {});

    // A stale/replayed error message from the correct origin but the wrong
    // state must never reject an unrelated in-flight call with the OAuth
    // error — state is validated first, regardless of message shape.
    dispatchSsoMessage(ISSUER_ORIGIN, {
      type: "greentic-sso",
      state: "some-other-flow-state",
      error: "access_denied",
      errorDescription: "User declined",
    });

    await expect(promise).rejects.toMatchObject({ code: "state_mismatch" });
  });

  it("rejects with popup_blocked when window.open returns null", async () => {
    vi.spyOn(window, "open").mockReturnValue(null);

    const promise = openAuthPopup("https://acme.greentic-id.com/oauth/authorize", {
      expectedOrigin: ISSUER_ORIGIN,
      expectedState: "state-123",
    });

    await expect(promise).rejects.toMatchObject({ code: "popup_blocked" });
    await expect(promise).rejects.toBeInstanceOf(GreenticSsoError);
  });

  it("rejects with popup_closed when the popup is closed before completing", async () => {
    vi.useFakeTimers();
    const fakePopup = makeFakePopup();
    vi.spyOn(window, "open").mockReturnValue(fakePopup as unknown as Window);

    const promise = openAuthPopup("https://acme.greentic-id.com/oauth/authorize", {
      expectedOrigin: ISSUER_ORIGIN,
      expectedState: "state-123",
    });
    promise.catch(() => {});

    fakePopup.closed = true;
    await vi.advanceTimersByTimeAsync(600);

    await expect(promise).rejects.toMatchObject({ code: "popup_closed" });
  });

  it("rejects with popup_timeout once timeoutMs elapses with no message and closes the popup", async () => {
    vi.useFakeTimers();
    const fakePopup = makeFakePopup();
    vi.spyOn(window, "open").mockReturnValue(fakePopup as unknown as Window);

    const promise = openAuthPopup("https://acme.greentic-id.com/oauth/authorize", {
      expectedOrigin: ISSUER_ORIGIN,
      expectedState: "state-123",
      timeoutMs: 1000,
    });
    promise.catch(() => {});

    await vi.advanceTimersByTimeAsync(1000);

    await expect(promise).rejects.toMatchObject({ code: "popup_timeout" });
    expect(fakePopup.close).toHaveBeenCalled();
  });

  it("removes the message listener after settling (no leak)", async () => {
    vi.spyOn(window, "open").mockReturnValue(makeFakePopup() as unknown as Window);
    const removeSpy = vi.spyOn(window, "removeEventListener");

    const promise = openAuthPopup("https://acme.greentic-id.com/oauth/authorize", {
      expectedOrigin: ISSUER_ORIGIN,
      expectedState: "state-123",
    });

    dispatchSsoMessage(ISSUER_ORIGIN, { type: "greentic-sso", code: "code-abc", state: "state-123" });
    await promise;

    expect(removeSpy).toHaveBeenCalledWith("message", expect.any(Function));
  });

  it("clears the closed-poll interval and timeout after settling (no leak)", async () => {
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    vi.spyOn(window, "open").mockReturnValue(makeFakePopup() as unknown as Window);

    const promise = openAuthPopup("https://acme.greentic-id.com/oauth/authorize", {
      expectedOrigin: ISSUER_ORIGIN,
      expectedState: "state-123",
    });

    dispatchSsoMessage(ISSUER_ORIGIN, { type: "greentic-sso", code: "code-abc", state: "state-123" });
    await promise;

    expect(clearIntervalSpy).toHaveBeenCalled();
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });
});
