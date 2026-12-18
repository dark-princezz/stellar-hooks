import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  useClaimableBalances,
  useClaimBalance,
  useCreateClaimableBalance,
  useFreighter,
  useTrustline,
} from "stellar-hooks";
import {
  assetLabel,
  buildPledgeClaimants,
  formatTimeRemaining,
  fromStroops,
  summarizeCampaign,
  toStroops,
  validatePledgeAmount,
  type Campaign,
  type Pledge,
  type PledgeStatus,
} from "./campaign";

export interface CrowdfundingPageProps {
  campaign: Campaign;
  /** Clock in milliseconds; injectable for tests. Defaults to `Date.now`. */
  now?: () => number;
  /** How often to re-evaluate the campaign phase (ms). Default 30s. */
  tickMs?: number;
  /** Storage for remembering amounts already claimed by the owner. */
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
}

const STATUS_LABEL: Record<PledgeStatus, string> = {
  locked: "Locked until deadline",
  "claimable-by-owner": "Claimable by owner",
  "awaiting-refund": "Goal missed — refund opens soon",
  refundable: "Refundable to backer",
};

function shortKey(key: string): string {
  return key.length > 12 ? `${key.slice(0, 4)}…${key.slice(-4)}` : key;
}

function formatUtc(seconds: number): string {
  return `${new Date(seconds * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function errorMessage(error: unknown): string | null {
  if (!error) return null;
  if (typeof error === "object" && error !== null && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

function defaultStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function CrowdfundingPage({ campaign, now = Date.now, tickMs = 30_000, storage }: CrowdfundingPageProps) {
  const store = storage === undefined ? defaultStorage() : storage;
  const claimedKey = `crowdfunding:${campaign.id}:claimed-stroops`;
  const amountId = useId();
  const amountErrorId = useId();

  // ── Clock ────────────────────────────────────────────────────────────────
  const [nowSeconds, setNowSeconds] = useState(() => Math.floor(now() / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNowSeconds(Math.floor(now() / 1000)), tickMs);
    return () => clearInterval(timer);
  }, [now, tickMs]);

  // ── Wallet & trustline ───────────────────────────────────────────────────
  const { isInstalled, isConnected, publicKey, connect } = useFreighter();
  const viewer = isConnected ? publicKey : null;
  const isOwner = viewer !== null && viewer === campaign.owner;
  const needsTrustline = campaign.asset.type === "credit";
  const trustlineHook = useTrustline(
    campaign.asset.type === "credit"
      ? { code: campaign.asset.code, issuer: campaign.asset.issuer, ...(viewer ? { publicKey: viewer } : {}) }
      : {},
  );
  const hasTrustline = !needsTrustline || trustlineHook.trustline !== null;

  // ── Pledges (claimable balances where the owner is a claimant) ───────────
  const { balances, isLoading: balancesLoading, error: balancesError, refetch } = useClaimableBalances(
    campaign.owner,
  );
  useEffect(() => {
    void refetch();
  }, [refetch]);

  const [claimedStroops, setClaimedStroops] = useState<bigint>(() => {
    try {
      const raw = store?.getItem(claimedKey);
      return raw && /^\d+$/.test(raw) ? BigInt(raw) : 0n;
    } catch {
      return 0n;
    }
  });

  const summary = useMemo(
    () => summarizeCampaign(balances, campaign, nowSeconds, claimedStroops),
    [balances, campaign, nowSeconds, claimedStroops],
  );

  // ── Transactions ─────────────────────────────────────────────────────────
  const [announcement, setAnnouncement] = useState("");
  const pendingClaim = useRef<{ pledge: Pledge; kind: "claim" | "refund" } | null>(null);

  const pledgeTx = useCreateClaimableBalance({
    onSuccess: () => {
      setAnnouncement("Pledge locked in a claimable balance. Thank you!");
      void refetch();
    },
  });

  const claimTx = useClaimBalance({
    onSuccess: () => {
      const pending = pendingClaim.current;
      pendingClaim.current = null;
      void refetch();
      if (!pending) return;
      const { pledge, kind } = pending;
      if (kind === "claim") {
        setClaimedStroops((prev) => {
          const next = prev + pledge.stroops;
          try {
            store?.setItem(claimedKey, next.toString());
          } catch {
            /* storage full or unavailable — total is still correct in memory */
          }
          return next;
        });
        setAnnouncement(`Claimed ${pledge.amount} ${assetLabel(campaign.asset)}.`);
      } else {
        setAnnouncement(`Refunded ${pledge.amount} ${assetLabel(campaign.asset)}.`);
      }
    },
  });

  // ── Pledge form ──────────────────────────────────────────────────────────
  const [amount, setAmount] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const onPledge = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      if (!viewer) return;
      const validation = validatePledgeAmount(amount);
      if (validation) {
        setFormError(validation);
        return;
      }
      setFormError(null);
      setAnnouncement("");
      try {
        await pledgeTx.create({
          asset: campaign.asset,
          amount: fromStroops(toStroops(amount)),
          claimants: buildPledgeClaimants(campaign, viewer),
        });
        setAmount("");
      } catch (err) {
        setFormError(errorMessage(err) ?? "Pledge failed.");
      }
    },
    [amount, campaign, pledgeTx, viewer],
  );

  const onClaim = useCallback(
    async (pledge: Pledge, kind: "claim" | "refund") => {
      pendingClaim.current = { pledge, kind };
      setAnnouncement("");
      try {
        await claimTx.claim(pledge.balanceId);
      } catch (err) {
        pendingClaim.current = null;
        setAnnouncement(`Could not complete the claim: ${errorMessage(err) ?? "unknown error"}`);
      }
    },
    [claimTx],
  );

  // ── Derived UI state ─────────────────────────────────────────────────────
  const label = assetLabel(campaign.asset);
  const busy = pledgeTx.isLoading || claimTx.isLoading;
  const txError = errorMessage(pledgeTx.error) ?? errorMessage(claimTx.error);

  let phaseText: string;
  if (summary.phase === "funding") {
    phaseText = `Funding open — closes in ${formatTimeRemaining(campaign.deadline, nowSeconds)}.`;
  } else if (summary.phase === "owner-claim") {
    phaseText = summary.goalMet
      ? `Goal reached! The owner can claim pledges until ${formatUtc(summary.refundOpensAt)}.`
      : `Goal not reached. Backers can reclaim their pledges from ${formatUtc(summary.refundOpensAt)}.`;
  } else {
    phaseText = "Refund window open — backers can reclaim any pledge that was not claimed.";
  }

  const viewerPledges = viewer ? summary.pledges.filter((p) => p.backer === viewer) : [];
  const viewerMustClaim =
    (isOwner && summary.phase === "owner-claim" && summary.goalMet) ||
    (viewerPledges.length > 0 && summary.phase === "refund");

  return (
    <main aria-labelledby="campaign-title" className="crowdfunding">
      <header>
        <h1 id="campaign-title">{campaign.title}</h1>
        <p>{campaign.description}</p>
      </header>

      <section aria-labelledby="progress-heading">
        <h2 id="progress-heading">Progress</h2>
        <dl>
          <dt>Goal</dt>
          <dd data-testid="goal">
            {fromStroops(summary.goalStroops)} {label}
          </dd>
          <dt>Pledged</dt>
          <dd data-testid="pledged">
            {summary.pledged} {label}
          </dd>
          <dt>Backers</dt>
          <dd data-testid="backers">{new Set(summary.pledges.map((p) => p.backer)).size}</dd>
          <dt>Deadline</dt>
          <dd data-testid="deadline">{formatUtc(campaign.deadline)}</dd>
        </dl>
        <div
          role="progressbar"
          aria-label="Funding progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(summary.percent)}
          aria-valuetext={`${summary.percent.toFixed(0)}% of goal`}
          style={{ background: "#e5e7eb", borderRadius: 4, height: 12 }}
        >
          <div style={{ width: `${summary.percent}%`, background: "#16a34a", height: "100%", borderRadius: 4 }} />
        </div>
        <p data-testid="phase">{phaseText}</p>
      </section>

      <section aria-labelledby="wallet-heading">
        <h2 id="wallet-heading">Your wallet</h2>
        {!isInstalled ? (
          <p>Install the Freighter browser extension to pledge.</p>
        ) : !viewer ? (
          <button type="button" onClick={() => void connect()}>
            Connect Freighter
          </button>
        ) : (
          <p>
            Connected as <code title={viewer}>{shortKey(viewer)}</code>
            {isOwner ? " (campaign owner)" : ""}
          </p>
        )}

        {viewer && needsTrustline && !hasTrustline && (
          <div role="status" data-testid="trustline-notice">
            <p>
              {label} is not a native asset: your account needs a trustline to {label} before it can
              {viewerMustClaim ? " claim these funds" : " pledge or later claim/refund"}.
            </p>
            <button
              type="button"
              onClick={() => void trustlineHook.submit()}
              disabled={trustlineHook.isLoading}
            >
              {trustlineHook.isLoading ? "Adding trustline…" : `Add ${label} trustline`}
            </button>
          </div>
        )}
      </section>

      {summary.phase === "funding" && viewer && !isOwner && (
        <section aria-labelledby="pledge-heading">
          <h2 id="pledge-heading">Make a pledge</h2>
          <p>
            Your pledge is locked in a claimable balance. The owner can claim it between the deadline and{" "}
            {formatUtc(summary.refundOpensAt)} if the goal is met; after that, you can reclaim anything left.
          </p>
          <form onSubmit={onPledge} noValidate>
            <label htmlFor={amountId}>Pledge amount ({label})</label>
            <input
              id={amountId}
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              aria-invalid={formError ? true : undefined}
              aria-describedby={formError ? amountErrorId : undefined}
              disabled={busy}
            />
            <button type="submit" disabled={busy || !hasTrustline}>
              {pledgeTx.isLoading ? "Pledging…" : "Pledge"}
            </button>
            {formError && (
              <p id={amountErrorId} role="alert">
                {formError}
              </p>
            )}
          </form>
        </section>
      )}

      <section aria-labelledby="pledges-heading">
        <h2 id="pledges-heading">Pledges</h2>
        <button type="button" onClick={() => void refetch()} disabled={balancesLoading}>
          {balancesLoading ? "Refreshing…" : "Refresh"}
        </button>
        {balancesError && <p role="alert">Could not load pledges: {balancesError.message}</p>}
        {summary.pledges.length === 0 ? (
          <p>No open pledges yet.</p>
        ) : (
          <table>
            <caption className="visually-hidden">Open pledges for this campaign</caption>
            <thead>
              <tr>
                <th scope="col">Backer</th>
                <th scope="col">Amount</th>
                <th scope="col">Status</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {summary.pledges.map((pledge) => {
                const canOwnerClaim = isOwner && pledge.status === "claimable-by-owner";
                const canRefund = viewer === pledge.backer && pledge.status === "refundable";
                return (
                  <tr key={pledge.balanceId} data-testid={`pledge-${pledge.balanceId}`}>
                    <td>
                      <code title={pledge.backer}>{shortKey(pledge.backer)}</code>
                      {viewer === pledge.backer ? " (you)" : ""}
                    </td>
                    <td>
                      {pledge.amount} {label}
                    </td>
                    <td>{STATUS_LABEL[pledge.status]}</td>
                    <td>
                      {canOwnerClaim && (
                        <button
                          type="button"
                          onClick={() => void onClaim(pledge, "claim")}
                          disabled={busy || !hasTrustline}
                          aria-label={`Claim ${pledge.amount} ${label} from ${shortKey(pledge.backer)}`}
                        >
                          Claim
                        </button>
                      )}
                      {canRefund && (
                        <button
                          type="button"
                          onClick={() => void onClaim(pledge, "refund")}
                          disabled={busy || !hasTrustline}
                          aria-label={`Refund ${pledge.amount} ${label}`}
                        >
                          Refund
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <div aria-live="polite" role="status" data-testid="announcer">
        {busy ? "Waiting for wallet signature and network confirmation…" : announcement}
      </div>
      {txError && (
        <p role="alert" data-testid="tx-error">
          Transaction failed: {txError}
        </p>
      )}
    </main>
  );
}
