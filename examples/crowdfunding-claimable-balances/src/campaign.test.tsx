/**
 * Deterministic tests for the crowdfunding campaign logic (predicates, phases,
 * pledge extraction). File uses .tsx so the root vitest `examples/**` glob runs it.
 */
import { describe, it, expect } from "vitest";
import type { ClaimableBalanceRecord } from "stellar-hooks";
import {
  backerPredicate,
  buildPledgeClaimants,
  extractPledges,
  formatTimeRemaining,
  fromStroops,
  getCampaignPhase,
  ownerPredicate,
  summarizeCampaign,
  toStroops,
  validatePledgeAmount,
} from "./campaign";
import { BACKER_A, BACKER_B, DEADLINE, OWNER, REFUND_AT, makeCampaign, pledgeRecord } from "./testFixtures";

const campaign = makeCampaign();

describe("amount helpers", () => {
  it("converts between whole units and stroops without float errors", () => {
    expect(toStroops("0.1")).toBe(1_000_000n);
    expect(toStroops("10.0000001")).toBe(100_000_001n);
    expect(fromStroops(toStroops("0.1") + toStroops("0.2"))).toBe("0.3");
    expect(fromStroops(50_000_000_000n)).toBe("5000");
  });

  it("validates pledge amounts", () => {
    expect(validatePledgeAmount("")).toMatch(/Enter an amount/);
    expect(validatePledgeAmount("-1")).toMatch(/positive number/);
    expect(validatePledgeAmount("1.12345678")).toMatch(/7 decimal/);
    expect(validatePledgeAmount("0")).toMatch(/greater than zero/);
    expect(validatePledgeAmount("25.5")).toBeNull();
  });
});

describe("predicates", () => {
  it("lets the owner claim only between the deadline and the refund time", () => {
    const pred = ownerPredicate(campaign);
    expect(pred.switch().name).toBe("claimPredicateAnd");
    const [notBefore, before] = pred.andPredicates();
    expect(notBefore!.switch().name).toBe("claimPredicateNot");
    expect(notBefore!.notPredicate()!.absBefore().toString()).toBe(String(DEADLINE));
    expect(before!.switch().name).toBe("claimPredicateBeforeAbsoluteTime");
    expect(before!.absBefore().toString()).toBe(String(REFUND_AT));
  });

  it("lets the backer reclaim only after the owner window closes", () => {
    const pred = backerPredicate(campaign);
    expect(pred.switch().name).toBe("claimPredicateNot");
    expect(pred.notPredicate()!.absBefore().toString()).toBe(String(REFUND_AT));
  });

  it("builds owner + backer claimants and rejects self-pledges", () => {
    const claimants = buildPledgeClaimants(campaign, BACKER_A);
    expect(claimants.map((c) => c.destination)).toEqual([OWNER, BACKER_A]);
    expect(() => buildPledgeClaimants(campaign, OWNER)).toThrow(/cannot pledge/);
  });
});

describe("phases", () => {
  it.each([
    [DEADLINE - 1, "funding"],
    [DEADLINE, "owner-claim"],
    [REFUND_AT - 1, "owner-claim"],
    [REFUND_AT, "refund"],
  ] as const)("at t=%i the phase is %s", (t, phase) => {
    expect(getCampaignPhase(campaign, t)).toBe(phase);
  });
});

describe("extractPledges / summarizeCampaign", () => {
  const records = [
    pledgeRecord("b1", BACKER_A, "60.0000000"),
    pledgeRecord("b2", BACKER_B, "50.0000000"),
    // Ignored: different asset, different campaign timing, unrelated balance.
    pledgeRecord("x1", BACKER_A, "999", { asset: `USDC:${BACKER_B}` }),
    pledgeRecord("x2", BACKER_A, "999", { deadline: DEADLINE + 1 }),
    {
      id: "x3",
      asset: "native",
      amount: "5",
      sponsor: BACKER_A,
      lastModifiedLedger: 1,
      claimants: [{ destination: OWNER, predicate: { unconditional: true } }],
    } satisfies ClaimableBalanceRecord,
  ];

  it("only counts balances matching this campaign's asset and predicates", () => {
    expect(extractPledges(records, campaign).map((p) => p.balanceId)).toEqual(["b1", "b2"]);
  });

  it("locks pledges during funding", () => {
    const s = summarizeCampaign(records, campaign, DEADLINE - 10);
    expect(s.phase).toBe("funding");
    expect(s.pledged).toBe("110");
    expect(s.goalMet).toBe(true);
    expect(s.percent).toBe(100);
    expect(s.pledges.every((p) => p.status === "locked")).toBe(true);
  });

  it("marks pledges claimable by the owner after the deadline when the goal is met", () => {
    const s = summarizeCampaign(records, campaign, DEADLINE + 10);
    expect(s.pledges.map((p) => p.status)).toEqual(["claimable-by-owner", "claimable-by-owner"]);
  });

  it("marks pledges awaiting refund when the goal was missed", () => {
    const s = summarizeCampaign([records[0]!], campaign, DEADLINE + 10);
    expect(s.goalMet).toBe(false);
    expect(s.percent).toBe(60);
    expect(s.pledges[0]!.status).toBe("awaiting-refund");
  });

  it("keeps the goal met while the owner claims pledges one by one", () => {
    // b1 already claimed (gone from Horizon) — 60 tracked as claimed.
    const s = summarizeCampaign([records[1]!], campaign, DEADLINE + 10, toStroops("60"));
    expect(s.goalMet).toBe(true);
    expect(s.pledges[0]!.status).toBe("claimable-by-owner");
  });

  it("makes everything refundable once the refund window opens", () => {
    const s = summarizeCampaign(records, campaign, REFUND_AT);
    expect(s.pledges.every((p) => p.status === "refundable")).toBe(true);
  });
});

describe("formatTimeRemaining", () => {
  it("formats days, hours and minutes", () => {
    expect(formatTimeRemaining(100, 100)).toBe("now");
    expect(formatTimeRemaining(2 * 86_400 + 3 * 3_600, 0)).toBe("2d 3h");
    expect(formatTimeRemaining(3_600 + 120, 0)).toBe("1h 2m");
    expect(formatTimeRemaining(30, 0)).toBe("1m");
  });
});
