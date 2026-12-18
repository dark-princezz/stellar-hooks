/**
 * @file useStandaloneDeepLinkReturn.ts
 * @description Restore pending app/transaction state when an installed PWA
 * (`display-mode: standalone`) comes back from an external wallet app.
 * @package stellar-hooks
 * @license MIT
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  clearPendingDeepLinkState,
  consumeDeepLinkReturn,
  isStandaloneDisplayMode,
  parseDeepLinkReturn,
  readPendingDeepLinkState,
  savePendingDeepLinkState,
  type DeepLinkRestoreResult,
  type DeepLinkStorage,
} from "../utils/standaloneDeepLink";

export interface UseStandaloneDeepLinkReturnOptions<TState> {
  /** Storage for the pending envelope. Defaults to `localStorage`. */
  storage?: DeepLinkStorage | null;
  storageKey?: string;
  /** Lifetime of a saved state in ms. Default 15 minutes. */
  ttlMs?: number;
  /**
   * Restore a pending state when the app is resumed without callback params
   * (common on iOS). Default `true`.
   */
  restoreWithoutCallback?: boolean;
  /**
   * Only handle returns when running standalone. Default `false`: callback
   * URLs are handled in a browser tab too, which is harmless and helps
   * Android, where the wallet may return to a tab instead of the PWA.
   */
  standaloneOnly?: boolean;
  /** Called once per successful restore (`restored` or `resumed`). */
  onRestore?: (result: Extract<DeepLinkRestoreResult<TState>, { state: TState }>) => void;
  /** Injectables for tests. */
  getUrl?: () => string;
  now?: () => number;
  win?: Window;
}

export interface UseStandaloneDeepLinkReturnResult<TState> {
  /** Whether the app currently runs as an installed PWA. */
  isStandalone: boolean;
  /** Latest consume outcome (`none` until something happens). */
  result: DeepLinkRestoreResult<TState>;
  /** Restored state from the latest `restored`/`resumed` result, else `null`. */
  restoredState: TState | null;
  /** Whether a saved state is waiting for the wallet round trip. */
  hasPending: boolean;
  /**
   * Persist `state` before leaving for the wallet. Returns the URL the wallet
   * should send the user back to (use it as the SEP-7 `callback`/return URL).
   */
  prepareRedirect: (state: TState, options?: { returnPath?: string; returnUrl?: string }) => {
    id: string;
    returnUrl: string;
  };
  /** Save state and navigate to `walletUrl`. Returns the return URL. */
  openWallet: (
    walletUrl: string,
    state: TState,
    options?: { returnPath?: string; returnUrl?: string },
  ) => string;
  /** Manually re-check the current URL / pending state (e.g. after routing). */
  check: () => DeepLinkRestoreResult<TState>;
  /** Drop any pending state and reset the result. */
  clear: () => void;
}

/**
 * Persist state before redirecting to a wallet app and restore it, exactly
 * once, when the installed PWA is relaunched by deep link or resumed.
 *
 * It checks on mount, on `pageshow` (bfcache restores) and when the document
 * becomes visible again, which covers wallets that return by reopening the
 * PWA and platforms (iOS) where the user switches back manually.
 *
 * @example
 * ```tsx
 * const { openWallet, result, restoredState } = useStandaloneDeepLinkReturn<{ xdr: string }>({
 *   onRestore: (r) => navigate(r.returnPath ?? "/"),
 * });
 *
 * // before leaving:
 * openWallet(buildLink({ type: "tx", xdr, callback: returnUrl }), { xdr }, { returnPath: "/send" });
 *
 * // after coming back:
 * if (result.status === "restored" && result.payload.signedXdr) submit(result.payload.signedXdr);
 * if (result.status === "resumed") pollTransactionStatus(restoredState!.xdr);
 * ```
 */
export function useStandaloneDeepLinkReturn<TState = unknown>(
  options: UseStandaloneDeepLinkReturnOptions<TState> = {},
): UseStandaloneDeepLinkReturnResult<TState> {
  const {
    storage,
    storageKey,
    ttlMs,
    restoreWithoutCallback = true,
    standaloneOnly = false,
    getUrl,
    now,
    win,
  } = options;

  const targetWindow = win ?? (typeof window !== "undefined" ? window : undefined);
  const [isStandalone, setIsStandalone] = useState(() => isStandaloneDisplayMode(targetWindow));
  const [result, setResult] = useState<DeepLinkRestoreResult<TState>>({ status: "none" });
  const [hasPending, setHasPending] = useState(
    () => readPendingDeepLinkState(storage === undefined ? undefined : storage, storageKey) !== null,
  );

  // Keep callbacks in refs so inline functions don't re-run the effect (which
  // would re-check right after `prepareRedirect` and "resume" prematurely).
  const onRestoreRef = useRef(options.onRestore);
  onRestoreRef.current = options.onRestore;
  const getUrlRef = useRef(getUrl);
  getUrlRef.current = getUrl;
  const nowRef = useRef(now);
  nowRef.current = now;
  /** Callback URL already consumed, so re-checks don't report it again. */
  const handledUrlRef = useRef<string | null>(null);

  const check = useCallback((): DeepLinkRestoreResult<TState> => {
    const standalone = isStandaloneDisplayMode(targetWindow);
    setIsStandalone(standalone);
    if (standaloneOnly && !standalone) return { status: "none" };

    const url = getUrlRef.current ? getUrlRef.current() : targetWindow?.location.href;
    const hasCallback = url !== undefined && parseDeepLinkReturn(url).kind !== "none";
    if (hasCallback && url === handledUrlRef.current) return { status: "none" };
    if (hasCallback && url !== undefined) handledUrlRef.current = url;

    const currentNow = nowRef.current;
    const next = consumeDeepLinkReturn<TState>({
      ...(url !== undefined ? { url } : {}),
      ...(storage !== undefined ? { storage } : {}),
      ...(storageKey !== undefined ? { storageKey } : {}),
      ...(currentNow !== undefined ? { now: currentNow } : {}),
      // Outside standalone mode only explicit callbacks are honoured: a plain
      // page reload in a tab must not "resume" a pending wallet flow.
      restoreWithoutCallback: restoreWithoutCallback && standalone,
      // Only rewrite the real address bar, never on an injected window.
      cleanUrl: win === undefined && getUrlRef.current === undefined,
    });

    if (next.status !== "none") {
      setResult(next);
      if (next.status === "restored" || next.status === "resumed") {
        onRestoreRef.current?.(next);
      }
    }
    setHasPending(readPendingDeepLinkState(storage === undefined ? undefined : storage, storageKey) !== null);
    return next;
  }, [targetWindow, win, standaloneOnly, storage, storageKey, restoreWithoutCallback]);

  // Check on mount, on bfcache restore, and whenever the app becomes visible.
  useEffect(() => {
    check();
    if (!targetWindow) return undefined;

    const doc = targetWindow.document;
    const onVisible = () => {
      if (!doc || doc.visibilityState === "visible") check();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) check();
    };

    doc?.addEventListener("visibilitychange", onVisible);
    targetWindow.addEventListener("pageshow", onPageShow);
    return () => {
      doc?.removeEventListener("visibilitychange", onVisible);
      targetWindow.removeEventListener("pageshow", onPageShow);
    };
  }, [check, targetWindow]);

  const prepareRedirect = useCallback(
    (state: TState, redirectOptions: { returnPath?: string; returnUrl?: string } = {}) => {
      const fallbackReturnUrl = targetWindow?.location.href;
      const returnUrl = redirectOptions.returnUrl ?? fallbackReturnUrl;
      const saved = savePendingDeepLinkState<TState>({
        state,
        ...(redirectOptions.returnPath !== undefined ? { returnPath: redirectOptions.returnPath } : {}),
        ...(returnUrl !== undefined ? { returnUrl } : {}),
        ...(ttlMs !== undefined ? { ttlMs } : {}),
        ...(storage !== undefined ? { storage } : {}),
        ...(storageKey !== undefined ? { storageKey } : {}),
        ...(nowRef.current !== undefined ? { now: nowRef.current } : {}),
      });
      setHasPending(true);
      return { id: saved.id, returnUrl: saved.returnUrl };
    },
    [targetWindow, ttlMs, storage, storageKey],
  );

  const openWallet = useCallback(
    (walletUrl: string, state: TState, redirectOptions?: { returnPath?: string; returnUrl?: string }) => {
      const { returnUrl } = prepareRedirect(state, redirectOptions);
      if (targetWindow) targetWindow.location.href = walletUrl;
      return returnUrl;
    },
    [prepareRedirect, targetWindow],
  );

  const clear = useCallback(() => {
    clearPendingDeepLinkState(storage === undefined ? undefined : storage, storageKey);
    setHasPending(false);
    setResult({ status: "none" });
  }, [storage, storageKey]);

  const restoredState =
    result.status === "restored" || result.status === "resumed" ? result.state : null;

  return { isStandalone, result, restoredState, hasPending, prepareRedirect, openWallet, check, clear };
}
