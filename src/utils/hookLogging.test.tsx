import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { StellarHooksProvider } from "../context";
import { useStellarQuery } from "../hooks/useStellarQuery";
import {
  configureHookLogging,
  createHookLogger,
  getHookLogLevel,
  registerHookLogging,
  setDebugLogging,
  type HookLogger,
  type HookLoggingConfig,
} from "./logger";

// The devtools tracker re-renders endlessly under a real provider in development.
// It is unrelated to logging, so leave it out of these tests.
vi.mock("../devtools/useHookActivityDebug", () => ({ useHookActivityDebug: () => {} }));

const createSink = () => ({
  debug: vi.fn<Parameters<HookLogger["debug"]>, void>(),
  info: vi.fn<Parameters<HookLogger["info"]>, void>(),
  warn: vi.fn<Parameters<HookLogger["warn"]>, void>(),
  error: vi.fn<Parameters<HookLogger["error"]>, void>(),
});

const logAll = (hook: string, parent?: string) => {
  const log = createHookLogger(hook, parent);
  log.debug("d");
  log.info("i");
  log.warn("w");
  log.error("e");
};

beforeEach(() => {
  setDebugLogging(null);
  configureHookLogging({});
});

afterEach(() => {
  setDebugLogging(null);
  configureHookLogging({});
  vi.restoreAllMocks();
});

describe("pluggable logger (#1327)", () => {
  it("sends messages and structured context to a custom logger", () => {
    const sink = createSink();
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    configureHookLogging({ logger: sink, level: "debug" });

    const error = new Error("boom");
    createHookLogger("usePayment").error("Submit failed", { error });

    expect(sink.error).toHaveBeenCalledTimes(1);
    expect(sink.error).toHaveBeenCalledWith("Submit failed", { hook: "usePayment", error });
    expect(consoleSpy).not.toHaveBeenCalled();
  });

  it("calls logger methods with their own `this`", () => {
    class Sink implements HookLogger {
      entries: string[] = [];
      debug(message: string) { this.entries.push(message); }
      info(message: string) { this.entries.push(message); }
      warn(message: string) { this.entries.push(message); }
      error(message: string) { this.entries.push(message); }
    }
    const sink = new Sink();
    configureHookLogging({ logger: sink, level: "debug" });

    logAll("usePayment");

    expect(sink.entries).toEqual(["d", "i", "w", "e"]);
  });

  it("defaults to warn and above when only a custom logger is set", () => {
    const sink = createSink();
    configureHookLogging({ logger: sink });

    logAll("usePayment");

    expect(sink.debug).not.toHaveBeenCalled();
    expect(sink.info).not.toHaveBeenCalled();
    expect(sink.warn).toHaveBeenCalledTimes(1);
    expect(sink.error).toHaveBeenCalledTimes(1);
  });

  it("is silent by default and falls back to the console once a level is set", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = createHookLogger("usePayment");

    log.error("hidden");
    expect(spy).not.toHaveBeenCalled();

    configureHookLogging({ level: "error" });
    log.error("shown", { code: 1 });
    expect(spy).toHaveBeenCalledWith("[stellar-hooks:usePayment] shown", { code: 1 });
  });

  it("does not let a failing logger break the hook", () => {
    const sink = createSink();
    sink.error.mockImplementation(() => {
      throw new Error("sink down");
    });
    configureHookLogging({ logger: sink });

    expect(() => createHookLogger("usePayment").error("e")).not.toThrow();
  });

  it("prints warnByDefault when unconfigured, and honours the configuration otherwise", () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = createHookLogger("usePayment", "useTransactionCore");

    log.warnByDefault("Retry 1/3");
    expect(spy).toHaveBeenCalledWith("[useTransactionCore] Retry 1/3");

    spy.mockClear();
    configureHookLogging({ hooks: { usePayment: "silent" } });
    log.warnByDefault("Retry 2/3");
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("per-hook log levels (#1329)", () => {
  it.each([
    ["debug", ["debug", "info", "warn", "error"]],
    ["info", ["info", "warn", "error"]],
    ["warn", ["warn", "error"]],
    ["error", ["error"]],
    ["silent", []],
  ] as const)("level %s lets through %j", (level, expected) => {
    const sink = createSink();
    configureHookLogging({ logger: sink, level });

    logAll("usePayment");

    const logged = (["debug", "info", "warn", "error"] as const).filter(
      (severity) => sink[severity].mock.calls.length > 0,
    );
    expect(logged).toEqual(expected);
  });

  it("isolates one noisy hook without changing the others", () => {
    const sink = createSink();
    configureHookLogging({ logger: sink, level: "silent", hooks: { usePayment: "debug" } });

    logAll("usePayment");
    logAll("useStellarAccount");

    const calls = Object.values(sink).flatMap((method) => method.mock.calls);
    expect(calls).toHaveLength(4);
    expect(calls.every(([, context]) => context.hook === "usePayment")).toBe(true);
  });

  it("falls back from hook, to parent hook, to global level", () => {
    configureHookLogging({
      level: "error",
      hooks: { usePayment: "debug", useTransactionCore: "info" },
    });

    expect(getHookLogLevel("usePayment", "useTransactionCore")).toBe("debug");
    expect(getHookLogLevel("useTrustline", "useTransactionCore")).toBe("info");
    expect(getHookLogLevel("useStellarAccount")).toBe("error");
  });

  it("applies a hook's level to its sub-labels", () => {
    configureHookLogging({ hooks: { useLiquidityPool: "info" } });
    expect(getHookLogLevel("useLiquidityPool-deposit")).toBe("info");
  });

  it("does not mistake inherited object keys for hook entries", () => {
    configureHookLogging({ level: "warn", hooks: {} });
    expect(getHookLogLevel("toString")).toBe("warn");
  });

  it("keeps a per-hook override while the debug flag is on", () => {
    configureHookLogging({ level: "error", hooks: { useStellarAccount: "silent" } });
    setDebugLogging(true);

    expect(getHookLogLevel("usePayment")).toBe("debug");
    expect(getHookLogLevel("useStellarAccount")).toBe("silent");
  });

  it("restores the previous configuration when a layer is removed", () => {
    configureHookLogging({ level: "error" });
    const removeFirst = registerHookLogging({ level: "info" });
    const removeSecond = registerHookLogging({ level: "debug" });

    removeFirst();
    expect(getHookLogLevel("usePayment")).toBe("debug");
    removeSecond();
    expect(getHookLogLevel("usePayment")).toBe("error");
  });
});

describe("provider `logging` prop", () => {
  const withLogging = (logging: HookLoggingConfig) =>
    function Wrapper({ children }: { children: React.ReactNode }) {
      return (
        <StellarHooksProvider network="testnet" logging={logging}>
          {children}
        </StellarHooksProvider>
      );
    };

  it("captures entries from the first fetch, named after the calling hook", async () => {
    const sink = createSink();
    // Must be stable: useStellarQuery refetches whenever the fetcher changes.
    const fetcher = async () => "ok";
    const { result, unmount } = renderHook(
      () => useStellarQuery(fetcher, { debugLabel: "useMyQuery" }),
      { wrapper: withLogging({ logger: sink, hooks: { useMyQuery: "debug" } }) },
    );

    await waitFor(() => expect(result.current.data).toBe("ok"));
    expect(sink.debug).toHaveBeenCalledWith(
      "Call: query",
      expect.objectContaining({ hook: "useMyQuery" }),
    );
    expect(sink.debug).toHaveBeenCalledWith("Fetch success", { hook: "useMyQuery" });

    unmount();
    expect(getHookLogLevel("useMyQuery")).toBe("silent");
  });

  it("reports query errors and respects a silenced hook", async () => {
    const sink = createSink();
    const wrapper = withLogging({ logger: sink, hooks: { useQuiet: "silent" } });
    const failure = async () => {
      throw new Error("horizon down");
    };

    const loud = renderHook(() => useStellarQuery(failure, { debugLabel: "useLoud" }), { wrapper });
    const quiet = renderHook(() => useStellarQuery(failure, { debugLabel: "useQuiet" }), { wrapper });
    await waitFor(() => expect(loud.result.current.error).not.toBeNull());
    await waitFor(() => expect(quiet.result.current.error).not.toBeNull());

    expect(sink.error).toHaveBeenCalledWith(
      "Fetch error",
      expect.objectContaining({ hook: "useLoud", error: expect.any(Error) }),
    );
    expect(sink.error.mock.calls.some(([, context]) => context.hook === "useQuiet")).toBe(false);
  });
});
