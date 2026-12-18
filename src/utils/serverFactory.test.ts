/**
 * Verifies that custom RPC / Horizon headers are attached to real SDK requests
 * (via the SDK's own HTTP clients with a stub adapter), only for the endpoint
 * they were configured for, merged safely with the default Content-Type.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Horizon, rpc } from "@stellar/stellar-sdk";
import {
  buildHorizonRequestHeaders,
  buildRpcRequestHeaders,
  clearEndpointHeaders,
  createHorizonServer,
  createRpcServer,
} from "./serverFactory";
import { getRpcServer, clearMemoizedServers } from "./memoizedServers";
import { setDebugLogging } from "./logger";

interface CapturedRequest {
  url: string;
  headers: Record<string, unknown> & { get?: (name: string) => unknown };
}

type Adapter = (config: { url?: string; headers?: unknown }) => Promise<unknown>;

interface ClientWithDefaults {
  defaults: { adapter?: unknown };
}

const RPC_URL = "https://rpc.private.example/v1";
const OTHER_RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon.private.example";

const rpcClient = rpc.AxiosClient as unknown as ClientWithDefaults;
const horizonClient = Horizon.AxiosClient as unknown as ClientWithDefaults;

let captured: CapturedRequest[] = [];
let originalRpcAdapter: unknown;
let originalHorizonAdapter: unknown;

function stubAdapter(data: unknown): Adapter {
  return async (config) => {
    captured.push({ url: String(config.url), headers: config.headers as CapturedRequest["headers"] });
    return { data, status: 200, statusText: "OK", headers: {}, config };
  };
}

function header(req: CapturedRequest | undefined, name: string): unknown {
  if (!req) return undefined;
  const h = req.headers;
  if (typeof h.get === "function") return h.get(name);
  const key = Object.keys(h).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? h[key] : undefined;
}

beforeEach(() => {
  captured = [];
  clearEndpointHeaders();
  clearMemoizedServers();
  originalRpcAdapter = rpcClient.defaults.adapter;
  originalHorizonAdapter = horizonClient.defaults.adapter;
  rpcClient.defaults.adapter = stubAdapter({ jsonrpc: "2.0", id: 1, result: { status: "healthy" } });
  horizonClient.defaults.adapter = stubAdapter({ _links: {} });
});

afterEach(() => {
  rpcClient.defaults.adapter = originalRpcAdapter;
  horizonClient.defaults.adapter = originalHorizonAdapter;
  clearEndpointHeaders();
  setDebugLogging(null);
});

describe("createRpcServer", () => {
  it("sends custom headers with Soroban RPC requests", async () => {
    const server = createRpcServer({
      sorobanRpcUrl: RPC_URL,
      rpcHeaders: { Authorization: "Bearer session-token", "x-api-key": "proxy-key" },
    });

    await server.getHealth();

    expect(captured).toHaveLength(1);
    expect(header(captured[0], "Authorization")).toBe("Bearer session-token");
    expect(header(captured[0], "x-api-key")).toBe("proxy-key");
  });

  it("keeps Content-Type application/json even if a custom header tries to override it", async () => {
    const server = createRpcServer({
      sorobanRpcUrl: RPC_URL,
      rpcHeaders: { "Content-Type": "text/plain", "x-api-key": "k" },
    });

    await server.getHealth();

    expect(String(header(captured[0], "Content-Type"))).toContain("application/json");
    expect(header(captured[0], "x-api-key")).toBe("k");
  });

  it("preserves the SDK's default client headers", async () => {
    const server = createRpcServer({ sorobanRpcUrl: RPC_URL, rpcHeaders: { "x-api-key": "k" } });
    await server.getHealth();
    expect(header(captured[0], "X-Client-Name")).toBe("js-soroban-client");
  });

  it("never sends one endpoint's headers to another endpoint", async () => {
    createRpcServer({ sorobanRpcUrl: RPC_URL, rpcHeaders: { "x-api-key": "private-key" } });
    const other = createRpcServer({ sorobanRpcUrl: OTHER_RPC_URL });

    await other.getHealth();

    expect(captured[0]?.url).toContain("soroban-testnet.stellar.org");
    expect(header(captured[0], "x-api-key")).toBeUndefined();
  });

  it("does not match look-alike hosts or sibling paths", async () => {
    createRpcServer({ sorobanRpcUrl: RPC_URL, rpcHeaders: { "x-api-key": "private-key" } });

    await createRpcServer({ sorobanRpcUrl: "https://rpc.private.example/v10" }).getHealth();
    await createRpcServer({ sorobanRpcUrl: "https://rpc.private.example.evil.io/v1" }).getHealth();

    expect(header(captured[0], "x-api-key")).toBeUndefined();
    expect(header(captured[1], "x-api-key")).toBeUndefined();
  });

  it("evaluates header factories per request so rotated tokens are used", async () => {
    let token = "t1";
    const server = createRpcServer({
      sorobanRpcUrl: RPC_URL,
      rpcHeaders: () => ({ Authorization: `Bearer ${token}` }),
    });

    await server.getHealth();
    token = "t2";
    await server.getHealth();

    expect(header(captured[0], "Authorization")).toBe("Bearer t1");
    expect(header(captured[1], "Authorization")).toBe("Bearer t2");
  });

  it("does not stack interceptors when servers are created repeatedly", async () => {
    for (let i = 0; i < 5; i += 1) {
      createRpcServer({ sorobanRpcUrl: RPC_URL, rpcHeaders: { "x-api-key": `k${i}` } });
    }
    await createRpcServer({ sorobanRpcUrl: RPC_URL, rpcHeaders: { "x-api-key": "latest" } }).getHealth();
    expect(header(captured[0], "x-api-key")).toBe("latest");
  });

  it("stops sending headers once they are removed from config", async () => {
    createRpcServer({ sorobanRpcUrl: RPC_URL, rpcHeaders: { "x-api-key": "k" } });
    await createRpcServer({ sorobanRpcUrl: RPC_URL }).getHealth();
    expect(header(captured[0], "x-api-key")).toBeUndefined();
  });

  it("throws a redacted error for invalid static headers at creation time", () => {
    expect(() =>
      createRpcServer({ sorobanRpcUrl: RPC_URL, rpcHeaders: { "x-api-key": "secret\r\nInjected: 1" } }),
    ).toThrow(/x-api-key/);
    expect(() =>
      createRpcServer({ sorobanRpcUrl: RPC_URL, rpcHeaders: { "x-api-key": "secret\r\nInjected: 1" } }),
    ).not.toThrow(/secret/);
  });

  it("logs only redacted header values when debug logging is on", () => {
    setDebugLogging(true);
    const debug = vi.spyOn(console, "debug").mockImplementation(() => undefined);

    createRpcServer({ sorobanRpcUrl: RPC_URL, rpcHeaders: { Authorization: "Bearer top-secret" } });

    const logged = JSON.stringify(debug.mock.calls);
    expect(logged).toContain("[REDACTED]");
    expect(logged).not.toContain("top-secret");
    debug.mockRestore();
  });

  it("forwards headers through memoized servers too", async () => {
    await getRpcServer(RPC_URL, { "x-api-key": "memo" }).getHealth();
    expect(header(captured[0], "x-api-key")).toBe("memo");
  });
});

describe("createHorizonServer", () => {
  it("sends custom headers with Horizon requests for that endpoint only", async () => {
    createHorizonServer({ horizonUrl: HORIZON_URL, horizonHeaders: { "x-api-key": "hz" } });

    const client = Horizon.AxiosClient as unknown as { get: (url: string) => Promise<unknown> };
    await client.get(`${HORIZON_URL}/ledgers?limit=1`);
    await client.get("https://horizon-testnet.stellar.org/ledgers");

    expect(header(captured[0], "x-api-key")).toBe("hz");
    expect(header(captured[1], "x-api-key")).toBeUndefined();
  });
});

describe("header builders", () => {
  it("returns null when nothing custom is configured", () => {
    expect(buildRpcRequestHeaders(undefined)).toBeNull();
    expect(buildRpcRequestHeaders({})).toBeNull();
    expect(buildHorizonRequestHeaders(undefined)).toBeNull();
  });

  it("merges RPC headers with the JSON Content-Type default", () => {
    expect(buildRpcRequestHeaders({ "x-api-key": "k" })).toEqual({
      "Content-Type": "application/json",
      "x-api-key": "k",
    });
  });

  it("does not add Content-Type for Horizon and strips custom overrides", () => {
    expect(buildHorizonRequestHeaders({ "content-type": "text/plain", "x-api-key": "k" })).toEqual({
      "x-api-key": "k",
    });
  });
});
