import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ConnectModal } from "../ConnectModal";

vi.mock("../../hooks/useWallet", () => ({
  useWallet: () => ({
    availableWallets: [],
    connect: vi.fn(),
    isConnecting: false,
    error: null,
  }),
}));

const pay = {
  type: "pay" as const,
  destination: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  amount: "1",
};

describe("<ConnectModal />", () => {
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
    render(<ConnectModal open onClose={() => {}} />);
    const close = screen.getByRole("button", { name: "Close" });
    close.focus();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Tab" });
    expect(document.activeElement).toBe(close);
  });

  it("offers a deep link for mobile handoff when no wallet is available", () => {
    render(<ConnectModal open onClose={() => {}} mobileHandoff={{ request: pay }} />);
    const link = screen.getByRole("link", { name: /mobile wallet/i });
    expect(link.getAttribute("href")).toMatch(/^web\+stellar:pay\?/);
  });
});
