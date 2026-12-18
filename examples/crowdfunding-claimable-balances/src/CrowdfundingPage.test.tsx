/**
 * @file CrowdfundingPage.test.tsx
 * @description Component tests for the crowdfunding reference app against mocked stellar-hooks.
 */
import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import type { ClaimableBalanceRecord } from "stellar-hooks";
import { CrowdfundingPage } from "./CrowdfundingPage";
import { BACKER_A, BACKER_B, DEADLINE, OWNER, REFUND_AT, makeCampaign, pledgeRecord } from "./testFixtures";

// ─── Mocked stellar-hooks ─────────────────────────────────────────────────────

const mocks = vi.hoisted(() => ({
  wallet: { isInstalled: true, isConnected: true, publicKey: "" as string | null },
  balances: [] as ClaimableBalanceRecord[],
  trustline: null as null | { assetCode: string },
  createOptions: {} as { onSuccess?: (hash: string) => void },
  claimOptions: {} as { onSuccess?: (hash: string) => void },
  create: vi.fn(),
  claim: vi.fn(),
  refetch: vi.fn(),
  connect: vi.fn(),
  addTrustline: vi.fn(),
}));

vi.mock("stellar-hooks", () => ({
  useFreighter: () => ({ ...mocks.wallet, connect: mocks.connect }),
  useClaimableBalances: () => ({
    balances: mocks.balances,
    isLoading: false,
    error: null,
    refetch: mocks.refetch,
    claim: vi.fn(),
  }),
  useCreateClaimableBalance: (options: { onSuccess?: (hash: string) => void }) => {
    mocks.createOptions = options;
    return { create: mocks.create, isLoading: false, error: null, status: "idle", reset: vi.fn() };
  },
  useClaimBalance: (options: { onSuccess?: (hash: string) => void }) => {
    mocks.claimOptions = options;
    return { claim: mocks.claim, isLoading: false, error: null, status: "idle", reset: vi.fn() };
  },
  useTrustline: () => ({ trustline: mocks.trustline, submit: mocks.addTrustline, isLoading: false }),
}));

// ─── Helpers ──────────────────────────────────────────────────────────────────

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

function renderAt(seconds: number, campaign = makeCampaign(), storage = memoryStorage()) {
  const utils = render(
    <CrowdfundingPage campaign={campaign} now={() => seconds * 1000} tickMs={60_000} storage={storage} />,
  );
  return { ...utils, storage };
}

beforeEach(() => {
  mocks.wallet.isInstalled = true;
  mocks.wallet.isConnected = true;
  mocks.wallet.publicKey = BACKER_A;
  mocks.balances = [pledgeRecord("b1", BACKER_A, "60.0000000"), pledgeRecord("b2", BACKER_B, "15.5000000")];
  mocks.trustline = null;
  mocks.create.mockReset().mockResolvedValue(undefined);
  mocks.claim.mockReset().mockResolvedValue(undefined);
  mocks.refetch.mockReset().mockResolvedValue(undefined);
});

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("CrowdfundingPage", () => {
  it("shows goal, pledged total, backers, deadline and progress", () => {
    renderAt(DEADLINE - 3 * 86_400);

    expect(screen.getByRole("heading", { level: 1, name: "Test campaign" })).toBeInTheDocument();
    expect(screen.getByTestId("goal")).toHaveTextContent("100 XLM");
    expect(screen.getByTestId("pledged")).toHaveTextContent("75.5 XLM");
    expect(screen.getByTestId("backers")).toHaveTextContent("2");
    expect(screen.getByTestId("deadline")).toHaveTextContent("2030-03-17 17:46 UTC");
    const bar = screen.getByRole("progressbar", { name: "Funding progress" });
    expect(bar).toHaveAttribute("aria-valuenow", "76");
    expect(screen.getByTestId("phase")).toHaveTextContent("Funding open — closes in 3d 0h.");
    expect(mocks.refetch).toHaveBeenCalled();
  });

  it("creates a pledge as a claimable balance with owner and backer predicates", async () => {
    renderAt(DEADLINE - 100);

    fireEvent.change(screen.getByLabelText("Pledge amount (XLM)"), { target: { value: "25.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Pledge" }));

    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    const params = mocks.create.mock.calls[0]![0];
    expect(params.asset).toEqual({ type: "native" });
    expect(params.amount).toBe("25.5");
    expect(params.claimants.map((c: { destination: string }) => c.destination)).toEqual([OWNER, BACKER_A]);
    expect(params.claimants[0].predicate.switch().name).toBe("claimPredicateAnd");
    expect(params.claimants[1].predicate.switch().name).toBe("claimPredicateNot");
    expect(params.claimants[1].predicate.notPredicate().absBefore().toString()).toBe(String(REFUND_AT));

    act(() => mocks.createOptions.onSuccess?.("hash"));
    expect(screen.getByTestId("announcer")).toHaveTextContent("Pledge locked in a claimable balance");
  });

  it("validates the pledge amount accessibly", () => {
    renderAt(DEADLINE - 100);

    const input = screen.getByLabelText("Pledge amount (XLM)");
    fireEvent.change(input, { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Pledge" }));

    expect(screen.getByRole("alert")).toHaveTextContent("positive number");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("hides the pledge form from the owner and after the deadline", () => {
    mocks.wallet.publicKey = OWNER;
    const { unmount } = renderAt(DEADLINE - 100);
    expect(screen.queryByLabelText(/Pledge amount/)).not.toBeInTheDocument();
    unmount();

    mocks.wallet.publicKey = BACKER_A;
    renderAt(DEADLINE + 1);
    expect(screen.queryByLabelText(/Pledge amount/)).not.toBeInTheDocument();
  });

  it("asks a disconnected visitor to connect", () => {
    mocks.wallet.isConnected = false;
    renderAt(DEADLINE - 100);
    fireEvent.click(screen.getByRole("button", { name: "Connect Freighter" }));
    expect(mocks.connect).toHaveBeenCalled();
  });

  it("lets the owner claim pledges after the deadline when the goal is met, tracking claimed totals", async () => {
    mocks.wallet.publicKey = OWNER;
    mocks.balances = [pledgeRecord("b1", BACKER_A, "60"), pledgeRecord("b2", BACKER_B, "50")];
    const { storage } = renderAt(DEADLINE + 60);

    expect(screen.getByTestId("phase")).toHaveTextContent("Goal reached!");
    const row = screen.getByTestId("pledge-b1");
    expect(within(row).getByText("Claimable by owner")).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: /Claim 60 XLM/ }));

    await waitFor(() => expect(mocks.claim).toHaveBeenCalledWith("b1"));
    act(() => mocks.claimOptions.onSuccess?.("hash"));

    expect(screen.getByTestId("announcer")).toHaveTextContent("Claimed 60 XLM.");
    expect(storage.data.get("crowdfunding:c1:claimed-stroops")).toBe("600000000");
  });

  it("does not offer the owner a claim when the goal was missed", () => {
    mocks.wallet.publicKey = OWNER;
    mocks.balances = [pledgeRecord("b1", BACKER_A, "10")];
    renderAt(DEADLINE + 60);

    expect(screen.getByTestId("phase")).toHaveTextContent("Goal not reached");
    expect(screen.getByText("Goal missed — refund opens soon")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Claim/ })).not.toBeInTheDocument();
  });

  it("lets a backer reclaim only their own pledge once the refund window opens", async () => {
    renderAt(REFUND_AT + 1);

    expect(screen.getByTestId("phase")).toHaveTextContent("Refund window open");
    const refund = screen.getByRole("button", { name: "Refund 60 XLM" });
    expect(within(screen.getByTestId("pledge-b2")).queryByRole("button")).not.toBeInTheDocument();

    fireEvent.click(refund);
    await waitFor(() => expect(mocks.claim).toHaveBeenCalledWith("b1"));
    act(() => mocks.claimOptions.onSuccess?.("hash"));
    expect(screen.getByTestId("announcer")).toHaveTextContent("Refunded 60 XLM.");
  });

  it("requires a trustline before claiming a non-native asset", () => {
    const issuer = `G${"I".repeat(55)}`;
    const campaign = makeCampaign({ asset: { type: "credit", code: "USDC", issuer } });
    mocks.wallet.publicKey = OWNER;
    mocks.balances = [pledgeRecord("b1", BACKER_A, "150", { asset: `USDC:${issuer}` })];
    const { rerender, storage } = renderAt(DEADLINE + 60, campaign);

    const notice = screen.getByTestId("trustline-notice");
    expect(notice).toHaveTextContent("needs a trustline to USDC before it can claim these funds");
    expect(screen.getByRole("button", { name: /Claim 150 USDC/ })).toBeDisabled();

    fireEvent.click(within(notice).getByRole("button", { name: "Add USDC trustline" }));
    expect(mocks.addTrustline).toHaveBeenCalled();

    mocks.trustline = { assetCode: "USDC" };
    rerender(
      <CrowdfundingPage campaign={campaign} now={() => (DEADLINE + 60) * 1000} tickMs={60_000} storage={storage} />,
    );
    expect(screen.queryByTestId("trustline-notice")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Claim 150 USDC/ })).toBeEnabled();
  });

  it("surfaces claim failures to assistive tech", async () => {
    mocks.wallet.publicKey = OWNER;
    mocks.balances = [pledgeRecord("b1", BACKER_A, "100")];
    mocks.claim.mockRejectedValueOnce({ type: "transaction", message: "op_does_not_exist" });
    renderAt(DEADLINE + 60);

    fireEvent.click(screen.getByRole("button", { name: /Claim 100 XLM/ }));
    await waitFor(() =>
      expect(screen.getByTestId("announcer")).toHaveTextContent("Could not complete the claim: op_does_not_exist"),
    );
  });
});
