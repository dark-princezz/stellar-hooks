import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkEndpoint,
  rankEndpoints,
  selectEndpoint,
  type EndpointHealth,
} from "./endpointSelection";

const PASSPHRASE = "Test SDF Network ; September 2015";

const endpoint = (url: string, overrides: Partial<EndpointHealth> = {}): EndpointHealth => ({
  url,
  healthy: true,
  latency: 100,
  ledger: 1000,
  error: null,
  checkedAt: new Date(0),
  ...overrides,
});
const down = (url: string) =>
  endpoint(url, { healthy: false, latency: Infinity, ledger: null, error: "HTTP 503" });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("rankEndpoints", () => {
  it("sorts healthy endpoints by latency and puts unhealthy ones last", () => {
    const ranked = rankEndpoints(
      [down("down"), endpoint("slow", { latency: 300 }), endpoint("fast", { latency: 20 })],
      12,
    );
    expect(ranked.map((e) => e.url)).toEqual(["fast", "slow", "down"]);
  });

  it("treats an endpoint that trails the others as stalled, even if it is fastest", () => {
    const ranked = rankEndpoints(
      [endpoint("stalled", { latency: 5, ledger: 900 }), endpoint("current", { ledger: 1000 })],
      12,
    );
    expect(ranked[0]?.url).toBe("current");
    expect(ranked[1]).toMatchObject({ healthy: false, error: "Stalled: 100 ledgers behind" });
  });

  it("accepts a lag up to the limit and endpoints that report no ledger", () => {
    const ranked = rankEndpoints(
      [endpoint("a"), endpoint("b", { ledger: 988 }), endpoint("c", { ledger: null })],
      12,
    );
    expect(ranked.every((e) => e.healthy)).toBe(true);
  });
});

describe("selectEndpoint", () => {
  it("prefers the fastest healthy endpoint", () => {
    const ranked = [endpoint("fast", { latency: 20 }), endpoint("slow", { latency: 300 })];
    expect(selectEndpoint(ranked, "slow", 50)).toBe("fast");
  });

  it("stays on a healthy endpoint when the gain is below the threshold", () => {
    const ranked = [endpoint("fast", { latency: 80 }), endpoint("current", { latency: 100 })];
    expect(selectEndpoint(ranked, "current", 50)).toBe("current");
  });

  it("leaves an unhealthy endpoint even for a slow one", () => {
    const ranked = [endpoint("slow", { latency: 2000 }), down("current")];
    expect(selectEndpoint(ranked, "current", 50)).toBe("slow");
  });

  it("stays put when nothing is healthy", () => {
    expect(selectEndpoint([down("a"), down("b")], "b", 50)).toBe("b");
  });
});

describe("checkEndpoint", () => {
  const options = { networkPassphrase: PASSPHRASE, timeout: 1000 };

  it("reads the ledger and latency from Horizon", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ history_latest_ledger: 42, network_passphrase: PASSPHRASE })),
    );
    const result = await checkEndpoint("horizon", "https://h.example", options);
    expect(result).toMatchObject({ healthy: true, ledger: 42, error: null });
    expect(Number.isFinite(result.latency)).toBe(true);
  });

  const stubRpc = (health: unknown, passphrase = PASSPHRASE) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) =>
        JSON.parse(init.body as string).method === "getHealth"
          ? json(health)
          : json({ result: { passphrase } }),
      ),
    );

  it("reads the ledger from Soroban RPC", async () => {
    stubRpc({ result: { status: "healthy", latestLedger: 7 } });
    const result = await checkEndpoint("sorobanRpc", "https://r.example", options);
    expect(result).toMatchObject({ healthy: true, ledger: 7 });
  });

  it("reports an RPC error as unhealthy", async () => {
    stubRpc({ error: { code: -32603, message: "latency is too high" } });
    const result = await checkEndpoint("sorobanRpc", "https://r.example", options);
    expect(result).toMatchObject({
      healthy: false,
      latency: Infinity,
      error: "latency is too high",
    });
  });

  it("rejects an endpoint that serves another network", async () => {
    stubRpc({ result: { status: "healthy", latestLedger: 7 } }, "Public Network");
    const result = await checkEndpoint("sorobanRpc", "https://r.example", options);
    expect(result.healthy).toBe(false);
    expect(result.error).toContain("different network: Public Network");
  });

  it("reports HTTP errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 503)));
    const result = await checkEndpoint("horizon", "https://h.example", options);
    expect(result).toMatchObject({ healthy: false, error: "HTTP 503" });
  });

  it("gives up on an endpoint that never answers", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    const pending = checkEndpoint("horizon", "https://h.example", options);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await pending).toMatchObject({ healthy: false, error: "Timed out after 1000 ms" });
  });
});
