import { afterEach, describe, expect, it, vi } from "vitest";
import { completeCallbackFromPopup, parseCallbackParams } from "./callback.js";

describe("parseCallbackParams", () => {
  it("extracts code and state from the search string", () => {
    expect(parseCallbackParams("?code=abc&state=xyz", "")).toEqual({ code: "abc", state: "xyz" });
  });

  it("extracts code and state from the hash when absent from search", () => {
    expect(parseCallbackParams("", "#code=abc&state=xyz")).toEqual({ code: "abc", state: "xyz" });
  });

  it("prefers search over hash when both are present", () => {
    expect(parseCallbackParams("?code=from-search", "#code=from-hash&state=from-hash-state")).toEqual({
      code: "from-search",
      state: "from-hash-state",
    });
  });

  it("extracts error and error_description from the search string", () => {
    expect(
      parseCallbackParams("?error=access_denied&error_description=User+declined&state=xyz", ""),
    ).toEqual({
      error: "access_denied",
      errorDescription: "User declined",
      state: "xyz",
    });
  });

  it("returns an empty object when there are no recognized params", () => {
    expect(parseCallbackParams("", "")).toEqual({});
  });

  it("handles a hash without a leading '#'", () => {
    expect(parseCallbackParams("", "code=abc&state=xyz")).toEqual({ code: "abc", state: "xyz" });
  });
});

describe("completeCallbackFromPopup", () => {
  afterEach(() => {
    window.history.pushState({}, "", "/");
    Object.defineProperty(window, "opener", { configurable: true, value: null });
    vi.restoreAllMocks();
  });

  it("posts { type: 'greentic-sso', code, state } to window.opener at window.location.origin, then closes", () => {
    window.history.pushState({}, "", "/callback?code=abc123&state=state-xyz");
    const postMessage = vi.fn();
    Object.defineProperty(window, "opener", { configurable: true, value: { postMessage } });
    const closeSpy = vi.spyOn(window, "close").mockImplementation(() => {});

    completeCallbackFromPopup();

    expect(postMessage).toHaveBeenCalledWith(
      { type: "greentic-sso", code: "abc123", state: "state-xyz" },
      window.location.origin,
    );
    expect(closeSpy).toHaveBeenCalled();
  });

  it("uses opts.allowedOrigin over window.location.origin when given", () => {
    window.history.pushState({}, "", "/callback?code=abc123&state=state-xyz");
    const postMessage = vi.fn();
    Object.defineProperty(window, "opener", { configurable: true, value: { postMessage } });
    vi.spyOn(window, "close").mockImplementation(() => {});

    completeCallbackFromPopup({ allowedOrigin: "https://issuer.example" });

    expect(postMessage).toHaveBeenCalledWith(
      { type: "greentic-sso", code: "abc123", state: "state-xyz" },
      "https://issuer.example",
    );
  });

  it("posts { type: 'greentic-sso', error, state } instead when an error param is present", () => {
    window.history.pushState({}, "", "/callback?error=access_denied&error_description=nope&state=state-xyz");
    const postMessage = vi.fn();
    Object.defineProperty(window, "opener", { configurable: true, value: { postMessage } });
    vi.spyOn(window, "close").mockImplementation(() => {});

    completeCallbackFromPopup();

    expect(postMessage).toHaveBeenCalledWith(
      { type: "greentic-sso", error: "access_denied", state: "state-xyz" },
      window.location.origin,
    );
  });

  it("does not throw and does not call postMessage when there is no opener", () => {
    window.history.pushState({}, "", "/callback?code=abc123&state=state-xyz");
    Object.defineProperty(window, "opener", { configurable: true, value: null });
    const closeSpy = vi.spyOn(window, "close").mockImplementation(() => {});

    expect(() => completeCallbackFromPopup()).not.toThrow();
    expect(closeSpy).toHaveBeenCalled();
  });

  it("never throws even if window.close() itself throws", () => {
    window.history.pushState({}, "", "/callback?code=abc123&state=state-xyz");
    Object.defineProperty(window, "opener", { configurable: true, value: null });
    vi.spyOn(window, "close").mockImplementation(() => {
      throw new Error("not implemented");
    });

    expect(() => completeCallbackFromPopup()).not.toThrow();
  });
});
