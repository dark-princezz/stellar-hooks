import { describe, it, expect, vi, afterEach } from "vitest";
import {
  TX_PERF_PREFIX,
  getTxMarkName,
  getTxMeasureName,
  markTransactionStageStart,
  markTransactionStageEnd,
  clearTransactionPerformanceMarks,
  type TransactionLifecycleStage,
} from "./performance";

describe("transaction lifecycle performance marks", () => {
  const originalPerformance = globalThis.performance;

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, "performance", {
      value: originalPerformance,
      configurable: true,
      writable: true,
    });
  });

  it("formats mark and measure names consistently", () => {
    const stages: TransactionLifecycleStage[] = ["build", "sign", "submit", "confirm"];
    for (const stage of stages) {
      expect(getTxMarkName(stage, "start")).toBe(`${TX_PERF_PREFIX}:${stage}:start`);
      expect(getTxMarkName(stage, "end")).toBe(`${TX_PERF_PREFIX}:${stage}:end`);
      expect(getTxMeasureName(stage)).toBe(`${TX_PERF_PREFIX}:${stage}`);
    }
  });

  it("records start mark, end mark, and measure for each stage", () => {
    const mark = vi.fn();
    const measure = vi.fn();
    Object.defineProperty(globalThis, "performance", {
      value: { mark, measure },
      configurable: true,
      writable: true,
    });

    const startMark = markTransactionStageStart("build");
    const endMark = markTransactionStageEnd("build", startMark);

    expect(startMark).toBe("stellar-hooks:tx:build:start");
    expect(endMark).toBe("stellar-hooks:tx:build:end");
    expect(mark).toHaveBeenNthCalledWith(1, "stellar-hooks:tx:build:start");
    expect(mark).toHaveBeenNthCalledWith(2, "stellar-hooks:tx:build:end");
    expect(measure).toHaveBeenCalledWith(
      "stellar-hooks:tx:build",
      "stellar-hooks:tx:build:start",
      "stellar-hooks:tx:build:end",
    );
  });

  it("skips performance.measure when startMark is missing or measure is unavailable", () => {
    const mark = vi.fn();
    Object.defineProperty(globalThis, "performance", {
      value: { mark },
      configurable: true,
      writable: true,
    });

    expect(markTransactionStageEnd("sign", null)).toBe("stellar-hooks:tx:sign:end");
    expect(mark).toHaveBeenCalledWith("stellar-hooks:tx:sign:end");
  });

  it("no-ops safely in SSR environments without performance API", () => {
    Object.defineProperty(globalThis, "performance", {
      value: undefined,
      configurable: true,
      writable: true,
    });

    expect(markTransactionStageStart("build")).toBeNull();
    expect(markTransactionStageEnd("build", "stellar-hooks:tx:build:start")).toBeNull();
    expect(() => clearTransactionPerformanceMarks()).not.toThrow();
  });

  it("swallows errors thrown by restricted performance implementations", () => {
    const mark = vi.fn(() => {
      throw new Error("performance disabled");
    });
    const clearMarks = vi.fn(() => {
      throw new Error("clearMarks disabled");
    });
    Object.defineProperty(globalThis, "performance", {
      value: { mark, clearMarks },
      configurable: true,
      writable: true,
    });

    expect(markTransactionStageStart("submit")).toBeNull();
    expect(markTransactionStageEnd("submit", "stellar-hooks:tx:submit:start")).toBeNull();
    expect(() => clearTransactionPerformanceMarks()).not.toThrow();
  });

  it("clears all transaction lifecycle marks and measures", () => {
    const clearMarks = vi.fn();
    const clearMeasures = vi.fn();
    Object.defineProperty(globalThis, "performance", {
      value: { mark: vi.fn(), clearMarks, clearMeasures },
      configurable: true,
      writable: true,
    });

    clearTransactionPerformanceMarks();

    expect(clearMarks).toHaveBeenCalledTimes(8);
    expect(clearMarks).toHaveBeenCalledWith("stellar-hooks:tx:build:start");
    expect(clearMarks).toHaveBeenCalledWith("stellar-hooks:tx:confirm:end");
    expect(clearMeasures).toHaveBeenCalledTimes(4);
    expect(clearMeasures).toHaveBeenCalledWith("stellar-hooks:tx:submit");
    expect(clearMeasures).toHaveBeenCalledWith("stellar-hooks:tx:confirm");
  });
});
