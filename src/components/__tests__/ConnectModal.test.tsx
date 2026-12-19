import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ConnectModal } from "../ConnectModal";
import type { WalletInfo } from "../../wallets/types";

const { mockConnect, mockUseWallet } = vi.hoisted(() => {
  const connect = vi.fn();
  return {
    mockConnect: connect,
    mockUseWallet: {
      wallets: [] as WalletInfo[],
      connect,
      isConnecting: false,
      error: null as Error | null,
    },
  };
});

vi.mock("../../hooks/useWallet", () => ({
  useWallet: () => mockUseWallet,
}));

const freighter: WalletInfo = {
  id: "freighter",
  name: "Freighter",
  isInstalled: true,
  meta: {
    name: "Freighter",
    description: "Browser extension",
    iconUrl: "",
    installUrl: "https://www.freighter.app",
    supportsSignMessage: true,
    supportsSignAuthEntry: true,
  },
};

const albedo: WalletInfo = {
  id: "albedo",
  name: "Albedo",
  isInstalled: false,
  meta: {
    name: "Albedo",
    description: "Web wallet",
    iconUrl: "",
    installUrl: "https://albedo.link",
    supportsSignMessage: true,
    supportsSignAuthEntry: true,
  },
};

const pay = {
  type: "pay" as const,
  destination: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  amount: "1",
};

describe("<ConnectModal />", () => {
  beforeEach(() => {
    mockUseWallet.wallets = [];
    mockUseWallet.isConnecting = false;
    mockUseWallet.error = null;
    mockConnect.mockReset();
  });

  it("renders nothing when closed", () => {
    render(<ConnectModal open={false} onClose={() => {}} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes on Escape and restores focus to the trigger", () => {
    const onClose = vi.fn();
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    trigger.focus();
    const { rerender } = render(<ConnectModal open onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
    rerender(<ConnectModal open={false} onClose={onClose} />);
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it("keeps Tab focus inside the dialog", () => {
    mockUseWallet.wallets = [freighter];
    render(<ConnectModal open onClose={() => {}} />);
    const close = screen.getByRole("button", { name: "Close" });
    close.focus();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Tab" });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Connect: Freighter" }),
    );
  });

  it("lists wallets with their install status", () => {
    mockUseWallet.wallets = [freighter, albedo];
    render(<ConnectModal open onClose={() => {}} />);

    expect(screen.getByTestId("wallet-status-freighter").textContent).toBe("Installed");
    expect(screen.getByTestId("wallet-status-albedo").textContent).toBe("Not installed");
    expect(
      (screen.getByRole("button", { name: "Not installed: Albedo" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("connects the wallet the user picks", async () => {
    mockUseWallet.wallets = [freighter];
    mockConnect.mockResolvedValue("GABC");
    const onConnect = vi.fn();
    const onClose = vi.fn();

    render(<ConnectModal open onClose={onClose} onConnect={onConnect} />);
    fireEvent.click(screen.getByRole("button", { name: "Connect: Freighter" }));

    await waitFor(() => expect(onConnect).toHaveBeenCalledWith("GABC"));
    expect(mockConnect).toHaveBeenCalledWith("freighter");
    expect(onClose).toHaveBeenCalled();
  });

  it("offers a deep link for mobile handoff when no wallet is available", () => {
    render(<ConnectModal open onClose={() => {}} mobileHandoff={{ request: pay }} />);
    const link = screen.getByRole("link", { name: /mobile wallet/i });
    expect(link.getAttribute("href")).toMatch(/^web\+stellar:pay\?/);
  });
});
