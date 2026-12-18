import { describe, it, expect } from "vitest";
import {
  DEFAULT_RPC_HEADERS,
  REDACTED_HEADER_VALUE,
  RpcHeaderConfigError,
  headersFingerprint,
  isSensitiveHeader,
  mergeRpcHeaders,
  redactHeaders,
  redactSensitiveValues,
  resolveRpcHeaders,
} from "./rpcHeaders";

describe("resolveRpcHeaders", () => {
  it("returns an empty object for undefined / null", () => {
    expect(resolveRpcHeaders(undefined)).toEqual({});
    expect(resolveRpcHeaders(null)).toEqual({});
  });

  it("returns a copy of a static header map", () => {
    const input = { "x-api-key": "abc" };
    const resolved = resolveRpcHeaders(input);
    expect(resolved).toEqual({ "x-api-key": "abc" });
    expect(resolved).not.toBe(input);
  });

  it("calls a header factory each time", () => {
    let n = 0;
    const factory = () => ({ Authorization: `Bearer t${++n}` });
    expect(resolveRpcHeaders(factory)).toEqual({ Authorization: "Bearer t1" });
    expect(resolveRpcHeaders(factory)).toEqual({ Authorization: "Bearer t2" });
  });

  it("rejects values containing CR/LF (header injection) without leaking the value", () => {
    const secret = "sk_live_SECRET\r\nX-Evil: 1";
    try {
      resolveRpcHeaders({ "x-api-key": secret });
      throw new Error("expected to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(RpcHeaderConfigError);
      expect((err as Error).message).toContain("x-api-key");
      expect((err as Error).message).not.toContain("sk_live_SECRET");
    }
  });

  it("rejects invalid header names and non-string values", () => {
    expect(() => resolveRpcHeaders({ "bad header": "x" })).toThrow(RpcHeaderConfigError);
    expect(() => resolveRpcHeaders({ "x-n": 1 as unknown as string })).toThrow(RpcHeaderConfigError);
  });

  it("rejects headers browsers forbid scripts from setting", () => {
    expect(() => resolveRpcHeaders({ Cookie: "a=b" })).toThrow(/browsers do not allow/);
    expect(() => resolveRpcHeaders({ Origin: "https://x" })).toThrow(RpcHeaderConfigError);
  });
});

describe("mergeRpcHeaders", () => {
  it("adds custom headers alongside the default Content-Type", () => {
    expect(mergeRpcHeaders(DEFAULT_RPC_HEADERS, { Authorization: "Bearer x" })).toEqual({
      "Content-Type": "application/json",
      Authorization: "Bearer x",
    });
  });

  it("never lets custom headers override Content-Type, regardless of casing", () => {
    const merged = mergeRpcHeaders(DEFAULT_RPC_HEADERS, {
      "content-type": "text/plain",
      "CONTENT-TYPE": "text/html",
      "x-api-key": "k",
    });
    expect(merged).toEqual({ "Content-Type": "application/json", "x-api-key": "k" });
  });

  it("replaces non-protected defaults case-insensitively without duplicates", () => {
    const merged = mergeRpcHeaders({ "X-Client": "a" }, { "x-client": "b" });
    expect(merged).toEqual({ "x-client": "b" });
  });

  it("does not mutate its inputs", () => {
    const defaults = { "Content-Type": "application/json" };
    const custom = { "x-api-key": "k" };
    mergeRpcHeaders(defaults, custom);
    expect(defaults).toEqual({ "Content-Type": "application/json" });
    expect(custom).toEqual({ "x-api-key": "k" });
  });
});

describe("redaction", () => {
  it("flags credential-bearing headers as sensitive", () => {
    for (const name of ["Authorization", "x-api-key", "X-API-KEY", "api_key", "X-Auth-Token", "Proxy-Authorization"]) {
      expect(isSensitiveHeader(name)).toBe(true);
    }
    for (const name of ["Content-Type", "Accept", "X-Client-Name"]) {
      expect(isSensitiveHeader(name)).toBe(false);
    }
  });

  it("redacts sensitive header values only", () => {
    expect(
      redactHeaders({ Authorization: "Bearer secret", "x-api-key": "k", Accept: "application/json" }),
    ).toEqual({
      Authorization: REDACTED_HEADER_VALUE,
      "x-api-key": REDACTED_HEADER_VALUE,
      Accept: "application/json",
    });
  });

  it("deep-redacts nested log payloads and keeps references when nothing changes", () => {
    const payload = { url: "https://rpc", request: { headers: { authorization: "Bearer s", accept: "x" } } };
    const redacted = redactSensitiveValues(payload);
    expect(JSON.stringify(redacted)).not.toContain("Bearer s");
    expect(redacted.request.headers.accept).toBe("x");
    expect(payload.request.headers.authorization).toBe("Bearer s");

    const clean = { a: 1, b: { c: "d" } };
    expect(redactSensitiveValues(clean)).toBe(clean);
  });

  it("handles circular structures", () => {
    const a: Record<string, unknown> = { token: "t" };
    a.self = a;
    const out = redactSensitiveValues(a) as Record<string, unknown>;
    expect(out.token).toBe(REDACTED_HEADER_VALUE);
  });
});

describe("headersFingerprint", () => {
  it("is order- and case-insensitive for names and never contains raw values", () => {
    const a = headersFingerprint({ "X-Api-Key": "super-secret", Accept: "json" });
    const b = headersFingerprint({ accept: "json", "x-api-key": "super-secret" });
    expect(a).toBe(b);
    expect(a).not.toContain("super-secret");
  });

  it("changes when a value changes", () => {
    expect(headersFingerprint({ a: "1" })).not.toBe(headersFingerprint({ a: "2" }));
    expect(headersFingerprint(undefined)).toBe("");
  });
});
