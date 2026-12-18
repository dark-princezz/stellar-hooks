/**
 * Utility for memoizing Horizon and RPC server instances.
 * Instances are cached per URL to avoid repeated construction.
 *
 * Custom headers are not baked into instances: they are looked up per request
 * from the endpoint registry in `serverFactory`, so a cached server always
 * sends the currently configured headers (including rotated tokens).
 */
import type { Horizon, rpc } from "@stellar/stellar-sdk";
import { createHorizonServer, createRpcServer, registerEndpointHeaders } from "./serverFactory";
import type { RpcHeaders } from "./rpcHeaders";

const horizonCache = new Map<string, Horizon.Server>();
const rpcCache = new Map<string, rpc.Server>();

export function getHorizonServer(url: string, headers?: RpcHeaders): Horizon.Server {
  let server = horizonCache.get(url);
  if (!server) {
    server = createHorizonServer({ horizonUrl: url, horizonHeaders: headers });
    horizonCache.set(url, server);
  } else {
    registerEndpointHeaders("horizon", url, headers);
  }
  return server;
}

export function getRpcServer(url: string, headers?: RpcHeaders): rpc.Server {
  let server = rpcCache.get(url);
  if (!server) {
    server = createRpcServer({ sorobanRpcUrl: url, rpcHeaders: headers });
    rpcCache.set(url, server);
  } else {
    registerEndpointHeaders("rpc", url, headers);
  }
  return server;
}

/** Clear memoized caches – useful for tests to avoid stale instances */
export function clearMemoizedServers(): void {
  horizonCache.clear();
  rpcCache.clear();
}
