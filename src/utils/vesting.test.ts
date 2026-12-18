import { describe, expect, it } from "vitest";
import { computeVestedAmount, describeVesting, parseVestingSchedule } from "./vesting";

const base = { total: 1000n, claimed: 0n, start: 100, cliff: 200, end: 1100 };

describe("vesting", () => {
  it("vests nothing before the cliff", () => {
    expect(computeVestedAmount(base, 199)).toBe(0n);
  });

  it("jumps to the linear amount at the cliff", () => {
    expect(computeVestedAmount(base, 200)).toBe(100n);
  });

  it("vests linearly and caps at the total", () => {
    expect(computeVestedAmount(base, 600)).toBe(500n);
    expect(computeVestedAmount(base, 1100)).toBe(1000n);
    expect(computeVestedAmount(base, 5000)).toBe(1000n);
  });

  it("derives claimable, remaining and locked", () => {
    const d = describeVesting({ ...base, claimed: 300n }, 600);
    expect(d.vested).toBe(500n);
    expect(d.claimable).toBe(200n);
    expect(d.remaining).toBe(700n);
    expect(d.locked).toBe(500n);
    expect(d.cliffReached).toBe(true);
    expect(d.fullyVested).toBe(false);
  });

  it("never reports negative claimable", () => {
    expect(describeVesting({ ...base, claimed: 900n }, 600).claimable).toBe(0n);
  });

  it("parses contract output", () => {
    expect(parseVestingSchedule({ total: 5n, claimed: 1, start: "1", cliff: 2, end: 3n })).toEqual({
      total: 5n,
      claimed: 1n,
      start: 1,
      cliff: 2,
      end: 3,
    });
    expect(() => parseVestingSchedule(null)).toThrow();
    expect(() => parseVestingSchedule({ total: 1n })).toThrow(/claimed/);
  });
});
