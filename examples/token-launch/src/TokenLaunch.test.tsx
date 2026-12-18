import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const { mocks } = vi.hoisted(() => ({
  mocks: {
    useFreighter: vi.fn(),
    useStellarAccount: vi.fn(),
    useTrustline: vi.fn(),
    usePathPayment: vi.fn(),
  },
}));

vi.mock("stellar-hooks", () => mocks);

import { TokenLaunch, isValidAmount, maxCostXlm } from "./TokenLaunch";

const TOKEN = { code: "LAUNCH", issuer: "GISSUER", priceXlm: 0.5 };
const USER = "GUSER";

const idleTx = {
  status: "idle",
  hash: null as string | null,
  error: null as { type: string; message: string } | null,
  isLoading: false,
  isSuccess: false,
  isError: false,
  reset: vi.fn(),
};

const changeTrust = vi.fn();
const submit = vi.fn();
const connect = vi.fn();
const refetch = vi.fn();

const setWallet = (overrides = {}) =>
  mocks.useFreighter.mockReturnValue({
    isInstalled: true,
    isConnected: true,
    publicKey: USER,
    isLoading: false,
    error: null,
    networkPassphraseMismatch: false,
    networkPassphraseWarning: null,
    connect,
    ...overrides,
  });

const setAccount = (balances: unknown[] | null, error: Error | null = null) =>
  mocks.useStellarAccount.mockReturnValue({
    data: balances && { balances },
    isLoading: false,
    error,
    refetch,
  });

const setTrust = (overrides = {}) =>
  mocks.useTrustline.mockReturnValue({ ...idleTx, changeTrust, ...overrides });

const setPurchase = (overrides = {}) =>
  mocks.usePathPayment.mockReturnValue({ ...idleTx, submit, ...overrides });

const LINE = { assetCode: "LAUNCH", assetIssuer: "GISSUER", balance: "25.0000000" };

beforeEach(() => {
  changeTrust.mockReset().mockResolvedValue(undefined);
  submit.mockReset().mockResolvedValue(undefined);
  refetch.mockReset().mockResolvedValue(undefined);
  setWallet();
  setAccount([]);
  setTrust();
  setPurchase();
});

describe("amount helpers", () => {
  it("validates Stellar amounts", () => {
    expect(isValidAmount("1.5")).toBe(true);
    expect(isValidAmount("0")).toBe(false);
    expect(isValidAmount("1.12345678")).toBe(false);
  });

  it("adds slippage to the maximum cost", () => {
    expect(maxCostXlm("10", 0.5)).toBe("5.0500000");
  });
});

describe("TokenLaunch", () => {
  it("links to Freighter when it is not installed", () => {
    setWallet({ isInstalled: false, isConnected: false, publicKey: null });
    render(<TokenLaunch token={TOKEN} />);
    expect(screen.getByRole("link", { name: "Install Freighter" })).toBeInTheDocument();
  });

  it("connects the wallet before mounting the signing hooks", () => {
    setWallet({ isConnected: false, publicKey: null });
    render(<TokenLaunch token={TOKEN} />);

    fireEvent.click(screen.getByRole("button", { name: "Connect Freighter" }));

    expect(connect).toHaveBeenCalledTimes(1);
    expect(mocks.useTrustline).not.toHaveBeenCalled();
    expect(mocks.usePathPayment).not.toHaveBeenCalled();
  });

  it("blocks the flow when the wallet is on another network", () => {
    setWallet({ networkPassphraseMismatch: true, networkPassphraseWarning: "Wrong network" });
    render(<TokenLaunch token={TOKEN} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Wrong network");
    expect(screen.queryByRole("button", { name: "Add trustline" })).not.toBeInTheDocument();
  });

  it("shows that trustlines are being checked", () => {
    setAccount(null);
    render(<TokenLaunch token={TOKEN} />);
    expect(screen.getByRole("status")).toHaveTextContent("Checking your trustlines");
  });

  it("explains an account that cannot be loaded and lets the user retry", () => {
    setAccount(null, new Error("Not Found"));
    render(<TokenLaunch token={TOKEN} />);

    expect(screen.getByRole("alert")).toHaveTextContent("funded with XLM");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("shows a pending trustline until it completes", async () => {
    let finish = () => {};
    changeTrust.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    render(<TokenLaunch token={TOKEN} />);

    expect(mocks.useTrustline).toHaveBeenCalledWith({
      publicKey: USER,
      code: "LAUNCH",
      issuer: "GISSUER",
    });
    fireEvent.click(screen.getByRole("button", { name: "Add trustline" }));
    expect(screen.getByRole("button", { name: "Adding trustline…" })).toBeDisabled();

    finish();
    await waitFor(() => expect(refetch).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("button", { name: "Add trustline" })).toBeEnabled();
  });

  it("shows an error when the user rejects the trustline", async () => {
    changeTrust.mockRejectedValue(new Error("User declined access"));
    render(<TokenLaunch token={TOKEN} />);

    fireEvent.click(screen.getByRole("button", { name: "Add trustline" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("User declined access");
  });

  it("ignores a token with the same code from another issuer", () => {
    setAccount([{ ...LINE, assetIssuer: "GSCAM" }]);
    render(<TokenLaunch token={TOKEN} />);
    expect(screen.getByRole("button", { name: "Add trustline" })).toBeInTheDocument();
  });

  it("buys with a strict-receive payment to the user's own account", async () => {
    setAccount([LINE]);
    render(<TokenLaunch token={TOKEN} />);
    expect(screen.getByText(/Your balance: 25\.0000000/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Amount of LAUNCH"), { target: { value: "20" } });
    expect(mocks.usePathPayment).toHaveBeenLastCalledWith({
      mode: "strict-receive",
      sendAsset: { type: "native" },
      sendAmount: "10.1000000",
      destination: USER,
      destAsset: { type: "credit", code: "LAUNCH", issuer: "GISSUER" },
      destMin: "20",
    });

    fireEvent.click(screen.getByRole("button", { name: "Buy LAUNCH" }));
    await waitFor(() => expect(refetch).toHaveBeenCalledTimes(1));
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("does not allow an invalid amount", () => {
    setAccount([LINE]);
    render(<TokenLaunch token={TOKEN} />);

    fireEvent.change(screen.getByLabelText("Amount of LAUNCH"), { target: { value: "0" } });

    expect(screen.getByRole("button", { name: "Buy LAUNCH" })).toBeDisabled();
  });

  it("shows a failed purchase", () => {
    setAccount([LINE]);
    setPurchase({ isError: true, error: { type: "network", message: "Too few offers" } });
    render(<TokenLaunch token={TOKEN} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Too few offers");
  });

  it("confirms a successful purchase", () => {
    setAccount([LINE]);
    setPurchase({ isSuccess: true, hash: "abc123" });
    render(<TokenLaunch token={TOKEN} />);
    expect(screen.getByRole("status")).toHaveTextContent("You received 10 LAUNCH");
    expect(screen.getByRole("status")).toHaveTextContent("abc123");
  });
});
