/**
 * Pure campaign logic for the crowdfunding reference app: predicate
 * construction, phase computation and pledge aggregation. No React, no network,
 * so it is easy to test deterministically.
 *
 * Timeline (all times are ledger close times, in unix seconds):
 *
 *   ── funding ──────────▶ deadline ── owner claim window ──▶ refundOpensAt ── refunds ──▶
 *      backers pledge         owner may claim each pledge       backer may reclaim
 *
 * Each pledge is one claimable balance with two claimants:
 *   - owner:  NOT before(deadline) AND before(refundOpensAt)
 *   - backer: NOT before(refundOpensAt)
 * The windows never overlap, so owner and backer can't race for the same pledge.
 *
 * The goal itself is NOT enforced on-chain: claimable-balance predicates only
 * know about time. This app only offers the owner a "Claim" button when the
 * goal is met, but a dishonest owner could claim anyway during their window.
 * Use a Soroban escrow contract when you need trustless goal enforcement.
 */
import { Claimant, type xdr } from "@stellar/stellar-sdk";
import type { ClaimableBalanceAsset, ClaimableBalanceRecord } from "stellar-hooks";

export interface Campaign {
  id: string;
  title: string;
  description: string;
  /** Account that receives the funds when the campaign succeeds. */
  owner: string;
  asset: ClaimableBalanceAsset;
  /** Funding goal in whole units, e.g. "5000". */
  goal: string;
  /** Pledging closes at this unix time (seconds). */
  deadline: number;
  /** How long after the deadline the owner may claim (seconds). */
  claimWindowSeconds: number;
}

export type CampaignPhase = "funding" | "owner-claim" | "refund";

export type PledgeStatus =
  /** Funding still open; nobody can claim yet. */
  | "locked"
  /** Goal met and within the owner's window. */
  | "claimable-by-owner"
  /** Goal missed; backer refunds open once the owner window ends. */
  | "awaiting-refund"
  /** Refund window open: the backer can reclaim. */
  | "refundable";

export interface Pledge {
  balanceId: string;
  backer: string;
  amount: string;
  stroops: bigint;
  status: PledgeStatus;
}

export interface CampaignSummary {
  phase: CampaignPhase;
  pledges: Pledge[];
  pledgedStroops: bigint;
  pledged: string;
  goalStroops: bigint;
  goalMet: boolean;
  /** 0–100, capped at 100. */
  percent: number;
  refundOpensAt: number;
}

const STROOPS_PER_UNIT = 10_000_000n;
const AMOUNT_RE = /^\d+(\.\d{1,7})?$/;

/** Parse a whole-unit decimal string to stroops. Throws on invalid input. */
export function toStroops(amount: string): bigint {
  const trimmed = amount.trim();
  if (!AMOUNT_RE.test(trimmed)) throw new Error(`Invalid amount: "${amount}"`);
  const [whole, fraction = ""] = trimmed.split(".");
  return BigInt(whole!) * STROOPS_PER_UNIT + BigInt(fraction.padEnd(7, "0"));
}

/** Format stroops as a whole-unit string without trailing zeros. */
export function fromStroops(stroops: bigint): string {
  const whole = stroops / STROOPS_PER_UNIT;
  const fraction = (stroops % STROOPS_PER_UNIT).toString().padStart(7, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

/** Validate a pledge amount string; returns an error message or null. */
export function validatePledgeAmount(amount: string): string | null {
  if (!amount.trim()) return "Enter an amount to pledge.";
  if (!AMOUNT_RE.test(amount.trim())) return "Use a positive number with at most 7 decimal places.";
  if (toStroops(amount) <= 0n) return "Pledge must be greater than zero.";
  return null;
}

export function refundOpensAt(campaign: Campaign): number {
  return campaign.deadline + campaign.claimWindowSeconds;
}

export function getCampaignPhase(campaign: Campaign, nowSeconds: number): CampaignPhase {
  if (nowSeconds < campaign.deadline) return "funding";
  if (nowSeconds < refundOpensAt(campaign)) return "owner-claim";
  return "refund";
}

export function assetKey(asset: ClaimableBalanceAsset): string {
  return asset.type === "native" ? "native" : `${asset.code}:${asset.issuer}`;
}

export function assetLabel(asset: ClaimableBalanceAsset): string {
  return asset.type === "native" ? "XLM" : asset.code;
}

/** Claim predicate for the campaign owner: [deadline, refundOpensAt). */
export function ownerPredicate(campaign: Campaign): xdr.ClaimPredicate {
  return Claimant.predicateAnd(
    Claimant.predicateNot(Claimant.predicateBeforeAbsoluteTime(String(campaign.deadline))),
    Claimant.predicateBeforeAbsoluteTime(String(refundOpensAt(campaign))),
  );
}

/** Claim predicate for the backer: [refundOpensAt, ∞). */
export function backerPredicate(campaign: Campaign): xdr.ClaimPredicate {
  return Claimant.predicateNot(Claimant.predicateBeforeAbsoluteTime(String(refundOpensAt(campaign))));
}

/** Claimants for a new pledge from `backer`. */
export function buildPledgeClaimants(campaign: Campaign, backer: string) {
  if (backer === campaign.owner) throw new Error("The campaign owner cannot pledge to their own campaign.");
  return [
    { destination: campaign.owner, predicate: ownerPredicate(campaign) },
    { destination: backer, predicate: backerPredicate(campaign) },
  ];
}

// ─── Reading pledges back from Horizon ────────────────────────────────────────

type RawPredicate = Record<string, unknown> | undefined;

/** Read an `abs_before` time from a Horizon predicate as unix seconds. */
function absBeforeSeconds(pred: RawPredicate): number | null {
  if (!pred) return null;
  const epoch = pred.abs_before_epoch ?? pred.absBeforeEpoch;
  if (epoch !== undefined && epoch !== null && !Number.isNaN(Number(epoch))) return Number(epoch);
  const iso = pred.abs_before ?? pred.absBefore;
  if (typeof iso === "string") {
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms)) return Math.floor(ms / 1000);
  }
  return null;
}

/** NOT before(t) → t */
function notBeforeSeconds(pred: RawPredicate): number | null {
  const inner = pred?.not as RawPredicate;
  return inner ? absBeforeSeconds(inner) : null;
}

function isOwnerPredicate(pred: RawPredicate, campaign: Campaign): boolean {
  const and = pred?.and;
  if (!Array.isArray(and) || and.length !== 2) return false;
  const [first, second] = and as RawPredicate[];
  const matches = (a: RawPredicate, b: RawPredicate) =>
    notBeforeSeconds(a) === campaign.deadline && absBeforeSeconds(b) === refundOpensAt(campaign);
  return matches(first, second) || matches(second, first);
}

function isBackerPredicate(pred: RawPredicate, campaign: Campaign): boolean {
  return notBeforeSeconds(pred) === refundOpensAt(campaign);
}

/**
 * Turn the owner's claimable balances (from `useClaimableBalances(owner)`) into
 * this campaign's pledges. Balances that don't match the campaign's asset and
 * exact predicate shape are ignored, so unrelated balances never count.
 */
export function extractPledges(records: ClaimableBalanceRecord[], campaign: Campaign): Omit<Pledge, "status">[] {
  const key = assetKey(campaign.asset);
  const pledges: Omit<Pledge, "status">[] = [];
  for (const record of records) {
    if (record.asset !== key || record.claimants.length !== 2) continue;
    const owner = record.claimants.find((c) => c.destination === campaign.owner);
    const backer = record.claimants.find((c) => c.destination !== campaign.owner);
    if (!owner || !backer) continue;
    if (!isOwnerPredicate(owner.predicate, campaign) || !isBackerPredicate(backer.predicate, campaign)) continue;
    let stroops: bigint;
    try {
      stroops = toStroops(record.amount);
    } catch {
      continue;
    }
    pledges.push({ balanceId: record.id, backer: backer.destination, amount: fromStroops(stroops), stroops });
  }
  return pledges;
}

function pledgeStatus(phase: CampaignPhase, goalMet: boolean): PledgeStatus {
  if (phase === "funding") return "locked";
  if (phase === "owner-claim") return goalMet ? "claimable-by-owner" : "awaiting-refund";
  return "refundable";
}

/**
 * Summarize the campaign at `nowSeconds`.
 *
 * After the owner claims a pledge its balance disappears from Horizon, so pass
 * the amount already claimed (`claimedStroops`) to keep the total and the
 * "goal met" decision stable while the owner claims pledges one by one.
 */
export function summarizeCampaign(
  records: ClaimableBalanceRecord[],
  campaign: Campaign,
  nowSeconds: number,
  claimedStroops: bigint = 0n,
): CampaignSummary {
  const phase = getCampaignPhase(campaign, nowSeconds);
  const raw = extractPledges(records, campaign);
  const pledgedStroops = raw.reduce((sum, p) => sum + p.stroops, 0n) + claimedStroops;
  const goalStroops = toStroops(campaign.goal);
  const goalMet = goalStroops > 0n && pledgedStroops >= goalStroops;
  const percent =
    goalStroops === 0n ? 0 : Math.min(100, Number((pledgedStroops * 10_000n) / goalStroops) / 100);

  return {
    phase,
    pledges: raw.map((p) => ({ ...p, status: pledgeStatus(phase, goalMet) })),
    pledgedStroops,
    pledged: fromStroops(pledgedStroops),
    goalStroops,
    goalMet,
    percent,
    refundOpensAt: refundOpensAt(campaign),
  };
}

/** Human-readable time remaining, e.g. "2d 3h", "45m", or "now". */
export function formatTimeRemaining(targetSeconds: number, nowSeconds: number): string {
  const diff = targetSeconds - nowSeconds;
  if (diff <= 0) return "now";
  const days = Math.floor(diff / 86_400);
  const hours = Math.floor((diff % 86_400) / 3_600);
  const minutes = Math.floor((diff % 3_600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${Math.max(1, minutes)}m`;
}
