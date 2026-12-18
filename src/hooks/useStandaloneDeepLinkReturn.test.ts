import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useStandaloneDeepLinkReturn } from "./useStandaloneDeepLinkReturn";
import { savePendingDeepLinkState, type DeepLinkStorage } from "../utils/standaloneDeepLink";

const ID = "abc123def456ghi7";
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

/** A minimal window with controllable display-mode, URL and visibility. */
function createFakeWindow(standalone: boolean, href = "https://app.example/") {
  const docListeners = new Map<string, Set<() => void>>();
  const winListeners = new Map<string, Set<(e: { persisted: boolean }) => void>>();
  const doc = {
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: (type: string, fn: () => void) => {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: () => void) => docListeners.get(type)?.delete(fn),
    referrer: "",
  };
  const location = { href };
  const win = {
    matchMedia: (q: string) => ({ matches: standalone && q === "(display-mode: standalone)" }),
    navigator: {},
    document: doc,
    location,
    addEventListener: (type: string, fn: (e: { persisted: boolean }) => void) => {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: (e: { persisted: boolean }) => void) => winListeners.get(type)?.delete(fn),
  };
  return {
    win: win as unknown as Window,
    location,
    setVisibility(state: DocumentVisibilityState) {
      doc.visibilityState = state;
      docListeners.get("visibilitychange")?.forEach((fn) => fn());
    },
    pageshow(persisted: boolean) {
      winListeners.get("pageshow")?.forEach((fn) => fn({ persisted }));
    },
    listenerCount: () => (docListeners.get("visibilitychange")?.size ?? 0) + (winListeners.get("pageshow")?.size ?? 0),
  };
}

function seed(storage: DeepLinkStorage, state: unknown = { xdr: "AAAA" }) {
  savePendingDeepLinkState({
    state,
    returnPath: "/send",
    returnUrl: "https://app.example/send",
    storage,
    now: () => NOW,
    generateId: () => ID,
  });
}

describe("useStandaloneDeepLinkReturn", () => {
  it("reports standalone display mode", () => {
    const fake = createFakeWindow(true);
    const { result } = renderHook(() =>
      useStandaloneDeepLinkReturn({ win: fake.win, storage: memoryStorage(), getUrl: () => fake.location.href }),
    );
    expect(result.current.isStandalone).toBe(true);
  });

  it("saves state before redirecting and returns a URL with a one-time id", () => {
    const fake = createFakeWindow(true, "https://app.example/send");
    const storage = memoryStorage();
    const { result } = renderHook(() =>
      useStandaloneDeepLinkReturn<{ xdr: string }>({
        win: fake.win,
        storage,
        now: () => NOW,
        getUrl: () => fake.location.href,
      }),
    );

    let returnUrl = "";
    act(() => {
      returnUrl = result.current.openWallet("web+stellar:tx?xdr=AAAA", { xdr: "AAAA" }, { returnPath: "/send" });
    });

    expect(fake.location.href).toBe("web+stellar:tx?xdr=AAAA");
    expect(new URL(returnUrl).searchParams.get("sh_return")).toBe("1");
    expect(result.current.hasPending).toBe(true);
    expect(storage.data.size).toBe(1);
  });

  it("restores state on launch via the deep-link callback and calls onRestore once", () => {
    const storage = memoryStorage();
    seed(storage);
    const fake = createFakeWindow(true, `https://app.example/send?sh_return=1&sh_rid=${ID}&status=success`);
    const onRestore = vi.fn();

    const { result, rerender } = renderHook(() =>
      useStandaloneDeepLinkReturn<{ xdr: string }>({
        win: fake.win,
        storage,
        now: () => NOW + 1000,
        getUrl: () => fake.location.href,
        onRestore,
      }),
    );

    expect(result.current.result.status).toBe("restored");
    expect(result.current.restoredState).toEqual({ xdr: "AAAA" });
    expect(result.current.hasPending).toBe(false);
    expect(onRestore).toHaveBeenCalledTimes(1);
    expect(storage.data.size).toBe(0);

    // Re-rendering / regaining focus must not replay the restore.
    rerender();
    act(() => fake.setVisibility("visible"));
    expect(onRestore).toHaveBeenCalledTimes(1);
  });

  it("restores when the standalone app becomes visible again without callback params", () => {
    const storage = memoryStorage();
    const fake = createFakeWindow(true, "https://app.example/send");
    const { result } = renderHook(() =>
      useStandaloneDeepLinkReturn<{ xdr: string }>({
        win: fake.win,
        storage,
        now: () => NOW,
        getUrl: () => fake.location.href,
      }),
    );
    expect(result.current.result.status).toBe("none");

    // User left for the wallet (state saved), then switched back.
    act(() => {
      result.current.prepareRedirect({ xdr: "BBBB" }, { returnPath: "/send" });
    });
    act(() => fake.setVisibility("hidden"));
    expect(result.current.result.status).toBe("none");
    act(() => fake.setVisibility("visible"));

    expect(result.current.result).toEqual({ status: "resumed", state: { xdr: "BBBB" }, returnPath: "/send" });
  });

  it("re-checks on bfcache pageshow", () => {
    const storage = memoryStorage();
    const fake = createFakeWindow(true, "https://app.example/");
    const { result } = renderHook(() =>
      useStandaloneDeepLinkReturn({ win: fake.win, storage, now: () => NOW, getUrl: () => fake.location.href }),
    );
    seed(storage);
    act(() => fake.pageshow(false));
    expect(result.current.result.status).toBe("none");
    act(() => fake.pageshow(true));
    expect(result.current.result.status).toBe("resumed");
  });

  it("in a browser tab, only honours explicit callbacks (a reload does not resume)", () => {
    const storage = memoryStorage();
    seed(storage);
    const fake = createFakeWindow(false, "https://app.example/send");
    const { result } = renderHook(() =>
      useStandaloneDeepLinkReturn({ win: fake.win, storage, now: () => NOW, getUrl: () => fake.location.href }),
    );
    expect(result.current.result.status).toBe("none");
    expect(result.current.hasPending).toBe(true);
  });

  it("standaloneOnly ignores callbacks outside an installed PWA", () => {
    const storage = memoryStorage();
    seed(storage);
    const fake = createFakeWindow(false, `https://app.example/?sh_return=1&sh_rid=${ID}`);
    const { result } = renderHook(() =>
      useStandaloneDeepLinkReturn({
        win: fake.win,
        storage,
        now: () => NOW,
        standaloneOnly: true,
        getUrl: () => fake.location.href,
      }),
    );
    expect(result.current.result.status).toBe("none");
    expect(storage.data.size).toBe(1);
  });

  it("surfaces malformed callbacks as invalid without throwing", () => {
    const storage = memoryStorage();
    seed(storage);
    const fake = createFakeWindow(true, `https://app.example/?sh_rid=${ID}&signed_xdr=%3Cbad%3E`);
    const { result } = renderHook(() =>
      useStandaloneDeepLinkReturn({ win: fake.win, storage, now: () => NOW, getUrl: () => fake.location.href }),
    );
    expect(result.current.result).toEqual({ status: "invalid", reason: "invalid-xdr" });
    expect(result.current.restoredState).toBeNull();
  });

  it("clear() drops pending state; listeners are removed on unmount", () => {
    const storage = memoryStorage();
    const fake = createFakeWindow(true);
    const { result, unmount } = renderHook(() =>
      useStandaloneDeepLinkReturn({ win: fake.win, storage, now: () => NOW, getUrl: () => fake.location.href }),
    );
    act(() => {
      result.current.prepareRedirect({ a: 1 });
    });
    act(() => result.current.clear());
    expect(storage.data.size).toBe(0);
    expect(result.current.hasPending).toBe(false);

    expect(fake.listenerCount()).toBe(2);
    unmount();
    expect(fake.listenerCount()).toBe(0);
  });
});
