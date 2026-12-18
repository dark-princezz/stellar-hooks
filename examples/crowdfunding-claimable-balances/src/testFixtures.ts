/** Shared fixtures for the crowdfunding example tests. */
import type { ClaimableBalanceRecord } from "stellar-hooks";
import type { Campaign } from "./campaign";

export const OWNER = `G${"O".repeat(55)}`;
export const BACKER_A = `G${"A".repeat(55)}`;
export const BACKER_B = `G${"B".repeat(55)}`;
export const DEADLINE = 1_900_000_000;
export const WINDOW = 7 * 24 * 60 * 60;
export const REFUND_AT = DEADLINE + WINDOW;

export function makeCampaign(overrides: Partial<Campaign> = {}): Campaign {
  return {
    id: "c1",
    title: "Test campaign",
    description: "A campaign used in tests.",
    owner: OWNER,
    asset: { type: "native" },
    goal: "100",
    deadline: DEADLINE,
    claimWindowSeconds: WINDOW,
    ...overrides,
  };
}

const iso = (s: number) => new Date(s * 1000).toISOString();

/** A Horizon-shaped claimable balance record for a pledge. */
export function pledgeRecord(
  id: string,
  backer: string,
  amount: string,
  overrides: Partial<{ asset: string; deadline: number; refundAt: number }> = {},
): ClaimableBalanceRecord {
  const deadline = overrides.deadline ?? DEADLINE;
  const refundAt = overrides.refundAt ?? REFUND_AT;
  return {
    id,
    asset: overrides.asset ?? "native",
    amount,
    sponsor: backer,
    lastModifiedLedger: 1,
    claimants: [
      {
        destination: OWNER,
        predicate: {
          and: [
            { not: { abs_before: iso(deadline), abs_before_epoch: String(deadline) } },
            { abs_before: iso(refundAt), abs_before_epoch: String(refundAt) },
          ],
        },
      },
      { destination: backer, predicate: { not: { abs_before: iso(refundAt), abs_before_epoch: String(refundAt) } } },
    ],
  };
}
