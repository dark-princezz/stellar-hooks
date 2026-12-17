import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const { mockUseOperations } = vi.hoisted(() => ({ mockUseOperations: vi.fn() }));

vi.mock("stellar-hooks", async () => {
  const { buildSep7PayUri } = await import("../../../src/utils/sep7");
  return {
    buildSep7PayUri,
    useOperations: mockUseOperations,
    useStellarContext: () => ({
      config: { networkPassphrase: "Test SDF Network ; September 2015" },
    }),
  };
});

import { TipJar } from "./TipJar";
import { isValidTipAmount, toTips, type TipOperation } from "./tips";

const RECIPIENT = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const SENDER = "GSENDERAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

const payment = (id: string, overrides: Partial<TipOperation> = {}): TipOperation => ({
  id,
  type: "payment",
  created_at: "2026-01-01T00:00:00Z",
  transaction_hash: `hash-${id}`,
  from: SENDER,
  to: RECIPIENT,
  amount: "5.0000000",
  asset_type: "native",
  ...overrides,
});

const feed = (operations: TipOperation[], overrides = {}) =>
  mockUseOperations.mockReturnValue({
    operations,
    isLoading: false,
    error: null,
    lastFetchedAt: new Date(),
    refetch: vi.fn(),
    ...overrides,
  });

const createLink = () =>
  fireEvent.click(screen.getByRole("button", { name: "Create payment link" }));

const linkParams = () => {
  const href = screen.getByRole("link", { name: "Open in wallet" }).getAttribute("href")!;
  return { href, params: new URLSearchParams(href.slice(href.indexOf("?"))) };
};

beforeEach(() => {
  feed([]);
});

describe("tip helpers", () => {
  it.each(["1", "0.5", "0.0000001"])("accepts %s", (amount) => {
    expect(isValidTipAmount(amount)).toBe(true);
  });

  it.each(["", "0", "-1", "abc", "1e3", "0.00000001"])("rejects %j", (amount) => {
    expect(isValidTipAmount(amount)).toBe(false);
  });

  it("keeps only incoming XLM payments", () => {
    const tips = toTips(
      [
        payment("in"),
        payment("out", { from: RECIPIENT, to: SENDER }),
        payment("token", { asset_type: "credit_alphanum4" }),
        { ...payment("trust"), type: "change_trust" },
        {
          id: "funding",
          type: "create_account",
          created_at: "2026-01-01T00:00:00Z",
          transaction_hash: "h",
          funder: SENDER,
          account: RECIPIENT,
          starting_balance: "10.0000000",
        },
      ],
      RECIPIENT,
    );
    expect(tips.map(({ id, amount }) => [id, amount])).toEqual([
      ["in", "5.0000000"],
      ["funding", "10.0000000"],
    ]);
  });
});

describe("TipJar", () => {
  it("creates a payment link from a preset and a message", () => {
    render(<TipJar recipient={RECIPIENT} />);

    fireEvent.click(screen.getByRole("button", { name: "10 XLM" }));
    fireEvent.change(screen.getByLabelText("Message (optional)"), {
      target: { value: "Great stream" },
    });
    createLink();

    const { href, params } = linkParams();
    expect(href.startsWith("web+stellar:pay?")).toBe(true);
    expect(href).toContain("memo=Great%20stream");
    expect(params.get("destination")).toBe(RECIPIENT);
    expect(params.get("amount")).toBe("10");
    expect(params.get("memo_type")).toBe("MEMO_TEXT");
    expect(params.get("network_passphrase")).toBe("Test SDF Network ; September 2015");
  });

  it("accepts a custom amount and leaves out an empty memo", () => {
    render(<TipJar recipient={RECIPIENT} />);

    fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "2.5" } });
    createLink();

    const { params } = linkParams();
    expect(params.get("amount")).toBe("2.5");
    expect(params.has("memo")).toBe(false);
  });

  it("shows an error for an invalid amount", () => {
    render(<TipJar recipient={RECIPIENT} />);

    fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "0" } });
    createLink();

    expect(screen.getByRole("alert")).toHaveTextContent("Enter an amount above 0");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("rejects a memo over 28 bytes", () => {
    render(<TipJar recipient={RECIPIENT} />);

    fireEvent.change(screen.getByLabelText("Message (optional)"), {
      target: { value: "☕".repeat(10) },
    });
    createLink();

    expect(screen.getByRole("alert")).toHaveTextContent("28 bytes");
  });

  it("removes the link when the form changes", () => {
    render(<TipJar recipient={RECIPIENT} />);
    createLink();
    expect(screen.getByRole("link")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "5 XLM" }));
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows loading, empty and error states", () => {
    feed([], { lastFetchedAt: null });
    const { rerender } = render(<TipJar recipient={RECIPIENT} />);
    expect(screen.getByText("Loading tips…")).toBeInTheDocument();

    feed([]);
    rerender(<TipJar recipient={RECIPIENT} />);
    expect(screen.getByText(/No tips yet/)).toBeInTheDocument();

    feed([], { lastFetchedAt: null, error: new Error("Not Found") });
    rerender(<TipJar recipient={RECIPIENT} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Not Found");
  });

  it("confirms only a tip that arrives after the link was created", () => {
    feed([payment("old")]);
    const { rerender } = render(<TipJar recipient={RECIPIENT} />);
    createLink();
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for your tip");

    feed([payment("new", { amount: "1.5000000" }), payment("old")]);
    rerender(<TipJar recipient={RECIPIENT} />);

    expect(screen.getByRole("status")).toHaveTextContent("A new tip of 1.5 XLM just arrived");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});
