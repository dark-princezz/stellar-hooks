/**
 * @file useEndpointSelector.ts
 * @description Internal hook that keeps the fastest healthy endpoint selected.
 * @package stellar-hooks
 * @license MIT
 */

import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import {
  checkEndpoint,
  DEFAULT_ENDPOINT_SELECTION,
  rankEndpoints,
  selectEndpoint,
  type EndpointHealth,
  type EndpointKind,
  type EndpointSelectionOptions,
} from "./endpointSelection";

export interface EndpointSelector {
  url: string;
  endpoints: EndpointHealth[];
  recheck: () => Promise<void>;
}

const NO_ENDPOINTS: EndpointHealth[] = [];

/**
 * @param primaryUrl - Used until the first check completes, and always a candidate.
 * @param extraUrls - Further candidates. With none, no checks are made.
 */
export function useEndpointSelector(
  kind: EndpointKind,
  primaryUrl: string,
  extraUrls: readonly string[],
  networkPassphrase: string,
  options: EndpointSelectionOptions = {},
): EndpointSelector {
  const {
    checkInterval = DEFAULT_ENDPOINT_SELECTION.checkInterval,
    timeout = DEFAULT_ENDPOINT_SELECTION.timeout,
    maxLedgerLag = DEFAULT_ENDPOINT_SELECTION.maxLedgerLag,
    switchThreshold = DEFAULT_ENDPOINT_SELECTION.switchThreshold,
  } = options;

  // A string key, so callers can pass inline arrays.
  const key = JSON.stringify([networkPassphrase, ...new Set([primaryUrl, ...extraUrls])]);
  const [state, setState] = useState<{ key: string; url: string; endpoints: EndpointHealth[] }>({
    key,
    url: primaryUrl,
    endpoints: NO_ENDPOINTS,
  });
  const checkRef = useRef<() => Promise<void>>(() => Promise.resolve());

  useEffect(() => {
    const [passphrase, ...urls] = JSON.parse(key) as [string, ...string[]];
    if (urls.length < 2) return;

    let cancelled = false;
    let inFlight: Promise<void> | null = null;

    const runChecks = async () => {
      const results = await Promise.all(
        urls.map((url) => checkEndpoint(kind, url, { networkPassphrase: passphrase, timeout })),
      );
      if (cancelled) return;
      const endpoints = rankEndpoints(results, maxLedgerLag);
      startTransition(() => {
        setState((previous) => {
          const current = previous.key === key ? previous.url : (urls[0] as string);
          return { key, endpoints, url: selectEndpoint(endpoints, current, switchThreshold) };
        });
      });
    };
    const check = () => {
      inFlight ??= runChecks().finally(() => {
        inFlight = null;
      });
      return inFlight;
    };
    const checkNow = () => void check();

    checkRef.current = check;
    checkNow();
    const interval = checkInterval > 0 ? setInterval(checkNow, checkInterval) : undefined;
    window.addEventListener?.("online", checkNow);

    return () => {
      cancelled = true;
      checkRef.current = () => Promise.resolve();
      clearInterval(interval);
      window.removeEventListener?.("online", checkNow);
    };
  }, [kind, key, checkInterval, timeout, maxLedgerLag, switchThreshold]);

  const recheck = useCallback(() => checkRef.current(), []);

  // Results for a previous network must not leak into the current one.
  const isCurrent = state.key === key;
  return {
    url: isCurrent ? state.url : primaryUrl,
    endpoints: isCurrent ? state.endpoints : NO_ENDPOINTS,
    recheck,
  };
}
