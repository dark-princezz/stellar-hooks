/**
 * @file performance.ts
 * @description SSR-safe Web Performance API helpers for recording Stellar transaction lifecycle marks and measures.
 * @package stellar-hooks
 * @license MIT
 */

/**
 * Transaction lifecycle stages tracked with browser performance marks.
 */
export type TransactionLifecycleStage = "build" | "sign" | "submit" | "confirm";

/** Prefix applied to all transaction lifecycle performance marks and measures. */
export const TX_PERF_PREFIX = "stellar-hooks:tx";

function getPerformanceApi(): Performance | null {
  if (typeof globalThis === "undefined") {
    return null;
  }

  const perf = globalThis.performance;
  if (!perf || typeof perf.mark !== "function") {
    return null;
  }

  return perf;
}

/**
 * Returns the performance mark name for a transaction stage boundary.
 */
export function getTxMarkName(stage: TransactionLifecycleStage, phase: "start" | "end"): string {
  return `${TX_PERF_PREFIX}:${stage}:${phase}`;
}

/**
 * Returns the performance measure name for a transaction stage.
 */
export function getTxMeasureName(stage: TransactionLifecycleStage): string {
  return `${TX_PERF_PREFIX}:${stage}`;
}

/**
 * Records the start mark for a transaction lifecycle stage.
 * Returns the mark name when recorded, or `null` if the Performance API is unavailable.
 */
export function markTransactionStageStart(stage: TransactionLifecycleStage): string | null {
  const perf = getPerformanceApi();
  if (!perf) {
    return null;
  }

  const startMark = getTxMarkName(stage, "start");
  try {
    perf.mark(startMark);
    return startMark;
  } catch {
    return null;
  }
}

/**
 * Records the end mark for a transaction lifecycle stage and, when a matching start mark
 * is provided, creates a `performance.measure()` entry spanning start to end.
 * Returns the end mark name when recorded, or `null` if the Performance API is unavailable.
 */
export function markTransactionStageEnd(
  stage: TransactionLifecycleStage,
  startMark?: string | null,
): string | null {
  const perf = getPerformanceApi();
  if (!perf) {
    return null;
  }

  const endMark = getTxMarkName(stage, "end");
  try {
    perf.mark(endMark);
    if (startMark && typeof perf.measure === "function") {
      perf.measure(getTxMeasureName(stage), startMark, endMark);
    }
    return endMark;
  } catch {
    return null;
  }
}

/**
 * Clears all transaction lifecycle marks and measures recorded by `stellar-hooks`.
 * Safe to call in SSR/Node environments where the Performance API is unavailable.
 */
export function clearTransactionPerformanceMarks(): void {
  const perf = getPerformanceApi();
  if (!perf) {
    return;
  }

  const stages: TransactionLifecycleStage[] = ["build", "sign", "submit", "confirm"];
  try {
    if (typeof perf.clearMarks === "function") {
      for (const stage of stages) {
        perf.clearMarks(getTxMarkName(stage, "start"));
        perf.clearMarks(getTxMarkName(stage, "end"));
      }
    }
    if (typeof perf.clearMeasures === "function") {
      for (const stage of stages) {
        perf.clearMeasures(getTxMeasureName(stage));
      }
    }
  } catch {
    // Ignore restricted/unsupported performance timeline implementations
  }
}
