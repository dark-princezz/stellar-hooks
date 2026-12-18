/**
 * @file vesting.ts
 * @description Pure helpers for cliff + linear vesting schedules.
 * @package stellar-hooks
 * @license MIT
 */

/** Raw schedule as stored by a vesting contract. Timestamps are unix seconds. */
export interface RawVestingSchedule {
  total: bigint;
  claimed: bigint;
  start: number;
  cliff: number;
  end: number;
}

/** Schedule with amounts derived for a point in time. */
export interface VestingSchedule extends RawVestingSchedule {
  /** Amount vested at `asOf` (includes anything already claimed). */
  vested: bigint;
  /** Vested but not yet claimed. */
  claimable: bigint;
  /** Not yet claimed (`total - claimed`). */
  remaining: bigint;
  /** Still locked (`total - vested`). */
  locked: bigint;
  /** True once `asOf` is at or after the cliff. */
  cliffReached: boolean;
  /** True once `asOf` is at or after the end. */
  fullyVested: boolean;
  /** Unix seconds the amounts were computed for. */
  asOf: number;
}

/**
 * Amount vested at `now` (unix seconds): nothing before the cliff, then linear
 * from `start` to `end`, everything at or after `end`.
 */
export function computeVestedAmount(schedule: RawVestingSchedule, now: number): bigint {
  const { total, start, cliff, end } = schedule;
  if (now < cliff) return 0n;
  if (now >= end || end <= start) return total;
  if (now <= start) return 0n;
  return (total * BigInt(now - start)) / BigInt(end - start);
}

/** Derive vested / claimable / remaining / locked amounts for `now`. */
export function describeVesting(schedule: RawVestingSchedule, now: number): VestingSchedule {
  const vested = computeVestedAmount(schedule, now);
  const claimable = vested > schedule.claimed ? vested - schedule.claimed : 0n;
  return {
    ...schedule,
    vested,
    claimable,
    remaining: schedule.total - schedule.claimed,
    locked: schedule.total - vested,
    cliffReached: now >= schedule.cliff,
    fullyVested: now >= schedule.end,
    asOf: now,
  };
}

/** Coerce a contract return value (`scValToNative` output) into a raw schedule. */
export function parseVestingSchedule(value: unknown): RawVestingSchedule {
  if (!value || typeof value !== "object") {
    throw new Error("Vesting contract returned no schedule.");
  }
  const v = value as Record<string, unknown>;
  const big = (k: string): bigint => {
    const x = v[k];
    if (typeof x === "bigint") return x;
    if (typeof x === "number" || typeof x === "string") return BigInt(x);
    throw new Error(`Vesting schedule is missing "${k}".`);
  };
  return {
    total: big("total"),
    claimed: big("claimed"),
    start: Number(big("start")),
    cliff: Number(big("cliff")),
    end: Number(big("end")),
  };
}
