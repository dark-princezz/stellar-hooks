/**
 * @file useEndpointHealth.ts
 * @description Hook exposing the endpoints in use and the health of every candidate.
 * @package stellar-hooks
 * @license MIT
 */

import { useContext } from "react";
import { EndpointHealthContext, type EndpointHealthContextValue } from "../context";

export type UseEndpointHealthReturn = EndpointHealthContextValue;

/**
 * Read the result of latency-based endpoint selection. Configure candidates with
 * the provider's `horizonUrls` and `sorobanRpcUrls` props.
 *
 * Other hooks already use the selected endpoints, so this is only needed to
 * display their health or to force a check.
 *
 * @example
 * ```tsx
 * const { horizon, recheck } = useEndpointHealth();
 *
 * return (
 *   <>
 *     <p>Using {horizon.url}</p>
 *     <ul>
 *       {horizon.endpoints.map((e) => (
 *         <li key={e.url}>{e.url}: {e.healthy ? `${Math.round(e.latency)} ms` : e.error}</li>
 *       ))}
 *     </ul>
 *     <button onClick={() => void recheck()}>Check again</button>
 *   </>
 * );
 * ```
 */
export function useEndpointHealth(): UseEndpointHealthReturn {
  const value = useContext(EndpointHealthContext);
  if (!value) {
    throw new Error("[stellar-hooks] useEndpointHealth must be used inside <StellarProvider>.");
  }
  return value;
}
