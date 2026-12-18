/**
 * @file ConnectModal.tsx
 * @description Accessible wallet connection dialog: focus trap, Escape to close, focus restored
 *   to the trigger, and an optional mobile handoff (deep link / QR code).
 * @package stellar-hooks
 * @license MIT
 */

import * as React from "react";
import { createPortal } from "react-dom";
import { useWallet } from "../hooks/useWallet";
import { useWalletDeepLink } from "../hooks/useWalletDeepLink";
import type {
  DeepLinkWallet,
  UseWalletDeepLinkOptions,
  WalletDeepLinkRequest,
} from "../hooks/useWalletDeepLink";
import type { WalletId } from "../wallets/types";

export interface ConnectModalMobileHandoff {
  /** The request the phone wallet should open (a pay or tx request). */
  request: WalletDeepLinkRequest;
  /** Which wallet's link format to use. Default `"sep7"` (any SEP-7 wallet). */
  wallet?: DeepLinkWallet;
  /** Custom base for `wallet: "custom"`. */
  customBase?: string;
  /**
   * Render a QR code for the link, e.g. `(link) => <QRCodeSVG value={link} />`.
   * No QR library is bundled; without this prop only the link is offered.
   */
  renderQr?: (link: string) => React.ReactNode;
}

export interface ConnectModalProps {
  /** Whether the dialog is shown. */
  open: boolean;
  /** Called on Escape, backdrop click, the close button, or after a successful connect. */
  onClose: () => void;
  /** Called with the public key after a wallet connects. */
  onConnect?: (publicKey: string) => void;
  /** Show a "Continue on your phone" section. Shown by default only when no wallet is detected. */
  mobileHandoff?: ConnectModalMobileHandoff;
  /** Dialog heading. @default "Connect a wallet" */
  title?: string;
  className?: string;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function MobileHandoff({ config }: { config: ConnectModalMobileHandoff }): React.JSX.Element | null {
  const deepLinkOptions: UseWalletDeepLinkOptions = {};
  if (config.wallet !== undefined) deepLinkOptions.wallet = config.wallet;
  if (config.customBase !== undefined) deepLinkOptions.customBase = config.customBase;
  const { buildLink } = useWalletDeepLink(deepLinkOptions);
  let link: string;
  try {
    link = buildLink(config.request);
  } catch (e) {
    return <p role="alert">{e instanceof Error ? e.message : "Unable to build a wallet link."}</p>;
  }
  return (
    <section aria-label="Continue on your phone">
      <h3>Continue on your phone</h3>
      {config.renderQr?.(link)}
      <p>
        <a href={link}>Open in your mobile wallet</a>
      </p>
    </section>
  );
}

/**
 * A dialog that lists every wallet connector, shows whether it is installed,
 * and connects the one the user picks.
 *
 * - Focus moves into the dialog on open and is **trapped** (Tab / Shift+Tab cycle).
 * - **Escape** or a backdrop click closes it; focus returns to the element that opened it.
 * - Only installed wallets can be selected; unavailable wallets stay visible with
 *   their status so the list does not shift as extensions are detected.
 * - With no extension available, `mobileHandoff` offers a deep link (and a QR code via `renderQr`).
 *
 * @example
 * ```tsx
 * const [open, setOpen] = useState(false);
 * <button onClick={() => setOpen(true)}>Connect</button>
 * <ConnectModal open={open} onClose={() => setOpen(false)} />
 * ```
 */
export function ConnectModal({
  open,
  onClose,
  onConnect,
  mobileHandoff,
  title = "Connect a wallet",
  className,
}: ConnectModalProps): React.JSX.Element | null {
  const { wallets, connect, isConnecting, error } = useWallet();
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const returnFocusRef = React.useRef<HTMLElement | null>(null);
  const titleId = React.useId();

  // Remember the opener, move focus in, and restore it on close.
  React.useEffect(() => {
    if (!open) return;
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    const first = dialog?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? dialog)?.focus();
    return () => {
      returnFocusRef.current?.focus?.();
    };
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab") return;
    const nodes = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (nodes.length === 0) {
      e.preventDefault();
      return;
    }
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (!first || !last) return;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !dialogRef.current?.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !dialogRef.current?.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  };

  const pick = async (id: WalletId) => {
    const pk = await connect(id);
    if (pk) {
      onConnect?.(pk);
      onClose();
    }
  };

  if (!open || typeof document === "undefined") return null;

  const installedCount = wallets.filter((wallet) => wallet.isInstalled).length;
  const showHandoff = mobileHandoff && (installedCount === 0 || mobileHandoff.renderQr);

  return createPortal(
    <div
      data-testid="connect-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.5)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={className}
        onKeyDown={onKeyDown}
        style={{ background: "var(--sh-modal-bg, #fff)", color: "var(--sh-modal-text, #0f172a)", padding: 24, borderRadius: 12, minWidth: 300, maxWidth: "90vw" }}
      >
        <h2 id={titleId}>{title}</h2>
        {wallets.length === 0 ? (
          <p>No wallet connectors are available.</p>
        ) : (
          <ul style={{ listStyle: "none", padding: 0 }}>
            {wallets.map((wallet) => (
              <li
                key={wallet.id}
                style={{
                  alignItems: "center",
                  display: "flex",
                  gap: 12,
                  justifyContent: "space-between",
                  padding: "6px 0",
                }}
              >
                <button
                  type="button"
                  disabled={isConnecting || !wallet.isInstalled}
                  onClick={() => void pick(wallet.id)}
                  aria-label={`${wallet.isInstalled ? "Connect" : "Not installed"}: ${wallet.name}`}
                  style={{
                    alignItems: "center",
                    display: "flex",
                    gap: 8,
                    opacity: wallet.isInstalled ? 1 : 0.6,
                  }}
                >
                  {wallet.meta.iconUrl && (
                    <img src={wallet.meta.iconUrl} alt="" width={20} height={20} />
                  )}
                  {wallet.name}
                </button>
                <span
                  data-testid={`wallet-status-${wallet.id}`}
                  style={{ color: wallet.isInstalled ? "inherit" : "#64748b", fontSize: 12 }}
                >
                  {wallet.isInstalled ? "Installed" : "Not installed"}
                </span>
              </li>
            ))}
          </ul>
        )}
        {showHandoff && <MobileHandoff config={mobileHandoff} />}
        {error && <p role="alert">{error.message}</p>}
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>,
    document.body,
  );
}
