import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  DEFAULT_DEEP_LINK_STORAGE_KEY,
  buildDeepLinkReturnUrl,
  clearPendingDeepLinkState,
  consumeDeepLinkReturn,
  isStandaloneDisplayMode,
  parseDeepLinkReturn,
  readPendingDeepLinkState,
  savePendingDeepLinkState,
  stripDeepLinkReturnParams,
  type DeepLinkStorage,
} from "./standaloneDeepLink";

const ID = "abc123def456ghi7";
const HASH = "a".repeat(64);
const XDR = "AAAAAgAAAAB+base64/xdr=";
const NOW = 1_800_000_000_000;

function memoryStorage(): DeepLinkStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

function fakeWindow(opts: { modes?: string[]; iosStandalone?: boolean; referrer?: string } = {}): Window {
  return {
    matchMedia: (query: string) => ({
      matches: (opts.modes ?? []).some((m) => query === `(display-mode: ${m})`),
    }),
    navigator: { standalone: opts.iosStandalone },
    document: { referrer: opts.referrer ?? "" },
  } as unknown as Window;
}

describe("isStandaloneDisplayMode", () => {
  it("detects display-mode: standalone", () => {
    expect(isStandaloneDisplayMode(fakeWindow({ modes: ["standalone"] }))).toBe(true);
  });

  it("detects fullscreen / minimal-ui installs", () => {
    expect(isStandaloneDisplayMode(fakeWindow({ modes: ["fullscreen"] }))).toBe(true);
    expect(isStandaloneDisplayMode(fakeWindow({ modes: ["minimal-ui"] }))).toBe(true);
  });

  it("detects iOS navigator.standalone", () => {
    expect(isStandaloneDisplayMode(fakeWindow({ iosStandalone: true }))).toBe(true);
  });

  it("detects Android TWA launches", () => {
    expect(isStandaloneDisplayMode(fakeWindow({ referrer: "android-app://com.example.twa/" }))).toBe(true);
  });

  it("returns false in a normal browser tab and without a window", () => {
    expect(isStandaloneDisplayMode(fakeWindow())).toBe(false);
    expect(isStandaloneDisplayMode(undefined)).toBe(false);
  });

  it("does not throw when matchMedia throws", () => {
    const win = { ...fakeWindow(), matchMedia: () => { throw new Error("nope"); } } as unknown as Window;
    expect(isStandaloneDisplayMode(win)).toBe(false);
  });
});

describe("savePendingDeepLinkState", () => {
  it("persists an envelope and returns a return URL carrying the id", () => {
    const storage = memoryStorage();
    const { id, returnUrl, envelope } = savePendingDeepLinkState({
      state: { step: "sign", amount: "10" },
      returnPath: "/send?step=2",
      returnUrl: "https://app.example/send?x=1",
      storage,
      now: () => NOW,
      generateId: () => ID,
      ttlMs: 60_000,
    });

    expect(id).toBe(ID);
    expect(envelope.expiresAt).toBe(NOW + 60_000);
    const url = new URL(returnUrl);
    expect(url.searchParams.get("sh_return")).toBe("1");
    expect(url.searchParams.get("sh_rid")).toBe(ID);
    expect(url.searchParams.get("x")).toBe("1");
    expect(JSON.parse(storage.data.get(DEFAULT_DEEP_LINK_STORAGE_KEY)!).state).toEqual({ step: "sign", amount: "10" });
  });

  it("rejects open-redirect return paths", () => {
    const storage = memoryStorage();
    for (const bad of ["https://evil.io", "//evil.io", "/\\evil.io", "relative"]) {
      const { envelope } = savePendingDeepLinkState({
        state: 1,
        returnPath: bad,
        returnUrl: "https://app.example/",
        storage,
        generateId: () => ID,
      });
      expect(envelope.returnPath).toBeNull();
    }
  });

  it("throws when storage is unavailable", () => {
    expect(() => savePendingDeepLinkState({ state: 1, storage: null, returnUrl: "https://a.b/" })).toThrow(
      /Storage is unavailable/,
    );
  });
});

describe("buildDeepLinkReturnUrl / stripDeepLinkReturnParams", () => {
  it("replaces stale return params from an earlier round trip", () => {
    const url = buildDeepLinkReturnUrl(`https://app.example/?sh_rid=oldoldold1&hash=${HASH}`, ID);
    const parsed = new URL(url);
    expect(parsed.searchParams.get("sh_rid")).toBe(ID);
    expect(parsed.searchParams.has("hash")).toBe(false);
  });

  it("rejects invalid ids", () => {
    expect(() => buildDeepLinkReturnUrl("https://app.example/", "bad id!")).toThrow();
  });

  it("removes return and callback params from query and hash, keeping others", () => {
    const cleaned = stripDeepLinkReturnParams(
      `https://app.example/send?keep=1&sh_return=1&sh_rid=${ID}&hash=${HASH}#signed_xdr=${XDR}&tab=a`,
    );
    expect(cleaned).toBe("https://app.example/send?keep=1#tab=a");
  });
});

describe("parseDeepLinkReturn", () => {
  it("returns none for a URL without return params", () => {
    expect(parseDeepLinkReturn("https://app.example/send?foo=1")).toEqual({ kind: "none" });
  });

  it("parses a successful callback with signed XDR and hash", () => {
    const result = parseDeepLinkReturn(
      `https://app.example/?sh_return=1&sh_rid=${ID}&signed_xdr=${encodeURIComponent(XDR)}&hash=${HASH.toUpperCase()}&status=signed`,
    );
    expect(result).toEqual({
      kind: "return",
      id: ID,
      payload: { signedXdr: XDR, txHash: HASH, status: "success" },
    });
  });

  it("restores '+' characters that URLSearchParams decoded as spaces", () => {
    const result = parseDeepLinkReturn(`https://app.example/?sh_rid=${ID}&xdr=AAAA+BBBB`);
    expect(result.kind === "return" && result.payload.signedXdr).toBe("AAAA+BBBB");
  });

  it("reads callback params from the URL fragment", () => {
    const result = parseDeepLinkReturn(`https://app.example/#sh_return=1&sh_rid=${ID}&status=cancelled`);
    expect(result).toEqual({ kind: "return", id: ID, payload: { status: "cancelled" } });
  });

  it.each([
    [`?sh_rid=short`, "invalid-id"],
    [`?sh_rid=${ID}&signed_xdr=%3Cscript%3E`, "invalid-xdr"],
    [`?sh_rid=${ID}&hash=xyz`, "invalid-hash"],
    [`?sh_rid=${ID}&status=pwned`, "invalid-status"],
    [`?sh_rid=${ID}&public_key=GABC`, "invalid-public-key"],
  ])("flags malformed callback %s as %s", (query, reason) => {
    expect(parseDeepLinkReturn(`https://app.example/${query}`)).toEqual({ kind: "malformed", reason });
  });

  it("sanitizes untrusted error text", () => {
    const result = parseDeepLinkReturn(
      `https://app.example/?sh_rid=${ID}&error=${encodeURIComponent("bad\r\nthing" + "x".repeat(600))}`,
    );
    expect(result.kind).toBe("return");
    if (result.kind === "return") {
      expect(result.payload.status).toBe("error");
      expect(result.payload.error).not.toMatch(/[\r\n]/);
      expect(result.payload.error!.length).toBeLessThanOrEqual(500);
    }
  });

  it("never throws on garbage input", () => {
    expect(() => parseDeepLinkReturn("http://[::1")).not.toThrow();
    expect(parseDeepLinkReturn("http://[::1").kind).toBe("malformed");
  });
});

describe("consumeDeepLinkReturn", () => {
  let storage: ReturnType<typeof memoryStorage>;

  beforeEach(() => {
    storage = memoryStorage();
    savePendingDeepLinkState({
      state: { draft: "pay 10 XLM" },
      returnPath: "/send",
      returnUrl: "https://app.example/send",
      storage,
      now: () => NOW,
      generateId: () => ID,
    });
  });

  it("restores state when the callback id matches, then clears it", () => {
    const result = consumeDeepLinkReturn({
      url: `https://app.example/send?sh_return=1&sh_rid=${ID}&hash=${HASH}`,
      storage,
      now: () => NOW + 1000,
      cleanUrl: false,
    });

    expect(result).toEqual({
      status: "restored",
      state: { draft: "pay 10 XLM" },
      returnPath: "/send",
      payload: { txHash: HASH },
    });
    expect(storage.data.size).toBe(0);
  });

  it("does not replay: consuming the same URL again finds nothing to restore", () => {
    const url = `https://app.example/send?sh_return=1&sh_rid=${ID}`;
    consumeDeepLinkReturn({ url, storage, now: () => NOW, cleanUrl: false });
    expect(consumeDeepLinkReturn({ url, storage, now: () => NOW, cleanUrl: false })).toEqual({
      status: "invalid",
      reason: "no-pending-state",
    });
  });

  it("rejects and clears pending state on an id mismatch", () => {
    const result = consumeDeepLinkReturn({
      url: "https://app.example/send?sh_return=1&sh_rid=zzzzzzzzzzzz",
      storage,
      now: () => NOW,
      cleanUrl: false,
    });
    expect(result).toEqual({ status: "invalid", reason: "id-mismatch" });
    expect(readPendingDeepLinkState(storage)).toBeNull();
  });

  it("keeps a valid pending state when the callback is malformed", () => {
    const result = consumeDeepLinkReturn({
      url: `https://app.example/send?sh_rid=${ID}&hash=not-a-hash`,
      storage,
      now: () => NOW,
      cleanUrl: false,
    });
    expect(result).toEqual({ status: "invalid", reason: "invalid-hash" });
    expect(readPendingDeepLinkState(storage)?.id).toBe(ID);
  });

  it("resumes without callback params (iOS manual switch-back) and clears state", () => {
    const result = consumeDeepLinkReturn({ url: "https://app.example/", storage, now: () => NOW, cleanUrl: false });
    expect(result).toEqual({ status: "resumed", state: { draft: "pay 10 XLM" }, returnPath: "/send" });
    expect(storage.data.size).toBe(0);
  });

  it("can require an explicit callback", () => {
    const result = consumeDeepLinkReturn({
      url: "https://app.example/",
      storage,
      now: () => NOW,
      restoreWithoutCallback: false,
      cleanUrl: false,
    });
    expect(result).toEqual({ status: "none" });
    expect(storage.data.size).toBe(1);
  });

  it("discards expired state", () => {
    const result = consumeDeepLinkReturn({
      url: `https://app.example/?sh_rid=${ID}`,
      storage,
      now: () => NOW + 16 * 60 * 1000,
      cleanUrl: false,
    });
    expect(result).toEqual({ status: "expired" });
    expect(storage.data.size).toBe(0);
  });

  it("discards corrupted storage without throwing", () => {
    storage.data.set(DEFAULT_DEEP_LINK_STORAGE_KEY, "{not json");
    expect(consumeDeepLinkReturn({ url: "https://app.example/", storage, cleanUrl: false })).toEqual({
      status: "none",
    });
    expect(storage.data.size).toBe(0);

    storage.data.set(DEFAULT_DEEP_LINK_STORAGE_KEY, JSON.stringify({ v: 99, id: ID }));
    expect(readPendingDeepLinkState(storage)).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it("strips return params from the address bar after consuming", () => {
    const replaceState = vi.spyOn(window.history, "replaceState");
    window.history.pushState({}, "", `/send?keep=1&sh_return=1&sh_rid=${ID}`);

    consumeDeepLinkReturn({ storage, now: () => NOW });

    expect(replaceState).toHaveBeenCalled();
    expect(window.location.search).toBe("?keep=1");
    replaceState.mockRestore();
    window.history.pushState({}, "", "/");
  });

  it("clearPendingDeepLinkState removes pending state", () => {
    clearPendingDeepLinkState(storage);
    expect(storage.data.size).toBe(0);
  });
});
