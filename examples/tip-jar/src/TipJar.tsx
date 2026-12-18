import React, { useMemo, useState } from "react";
import { useOperations, useStellarContext } from "stellar-hooks";
import { buildTipLink, isValidTipAmount, toTips, type TipOperation } from "./tips";

export interface TipJarProps {
  /** Account (G...) that receives the tips. */
  recipient: string;
  title?: string;
  /** Suggested amounts in XLM. */
  presets?: string[];
  /** How often to check for new tips, in milliseconds. */
  pollInterval?: number;
}

const DEFAULT_PRESETS = ["1", "5", "10"];

const shorten = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;
const formatAmount = (amount: string) =>
  amount.includes(".") ? amount.replace(/\.?0+$/, "") : amount;

/** Embeddable tip jar: creates a payment link and lists tips as they arrive. */
export function TipJar({
  recipient,
  title = "Leave a tip",
  presets = DEFAULT_PRESETS,
  pollInterval = 5000,
}: TipJarProps) {
  const { config } = useStellarContext();
  const [amount, setAmount] = useState(presets[0] ?? "");
  const [memo, setMemo] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Tips already listed when the link was created; anything else is new.
  const [seenIds, setSeenIds] = useState<ReadonlySet<string> | null>(null);

  const { operations, error, lastFetchedAt } = useOperations({
    accountId: recipient,
    limit: 25,
    refetchInterval: pollInterval,
  });

  const tips = useMemo(
    () => toTips(operations as unknown as TipOperation[], recipient),
    [operations, recipient],
  );
  const newTip = link && seenIds ? tips.find((tip) => !seenIds.has(tip.id)) : undefined;

  // A link no longer matches the form once a field changes.
  const clearLink = () => {
    setLink(null);
    setFormError(null);
    setCopied(false);
  };

  const createLink = (event: React.FormEvent) => {
    event.preventDefault();
    clearLink();

    if (!isValidTipAmount(amount)) {
      setFormError("Enter an amount above 0 with at most 7 decimals.");
      return;
    }
    try {
      setLink(
        buildTipLink({
          recipient,
          amount,
          memo: memo.trim(),
          networkPassphrase: config.networkPassphrase,
        }),
      );
      // Until the feed has loaded we cannot tell old tips from new ones.
      setSeenIds(lastFetchedAt ? new Set(tips.map((tip) => tip.id)) : null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    }
  };

  const copyLink = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setFormError("Could not copy the link. Select it and copy it manually.");
    }
  };

  return (
    <section className="tip-jar" aria-label={title}>
      <h2>{title}</h2>
      <p className="muted">
        Tips go to <code title={recipient}>{shorten(recipient)}</code>
      </p>

      <form onSubmit={createLink} noValidate>
        <div className="presets" role="group" aria-label="Suggested amounts">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={amount === preset}
              onClick={() => {
                setAmount(preset);
                clearLink();
              }}
            >
              {preset} XLM
            </button>
          ))}
        </div>

        <label>
          Amount (XLM)
          <input
            inputMode="decimal"
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value.trim());
              clearLink();
            }}
          />
        </label>

        <label>
          Message (optional)
          <input
            value={memo}
            maxLength={28}
            onChange={(event) => {
              setMemo(event.target.value);
              clearLink();
            }}
          />
        </label>
        <p className="muted">Messages are stored publicly on the Stellar network.</p>

        <button type="submit" className="primary">
          Create payment link
        </button>
      </form>

      {formError && <p role="alert">{formError}</p>}

      {link && (
        <div className="link-box">
          <code className="link">{link}</code>
          <div className="actions">
            <a className="primary" href={link}>
              Open in wallet
            </a>
            <button type="button" onClick={copyLink}>
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>
        </div>
      )}

      <div role="status">
        {newTip
          ? `A new tip of ${formatAmount(newTip.amount)} XLM just arrived. Thank you!`
          : link && "Waiting for your tip to arrive…"}
      </div>

      <h3>Recent tips</h3>
      {error && <p role="alert">Could not load tips: {error.message}</p>}
      {!lastFetchedAt && !error && <p>Loading tips…</p>}
      {lastFetchedAt && tips.length === 0 && <p>No tips yet. Be the first!</p>}
      {tips.length > 0 && (
        <ul className="tips" aria-label="Recent tips">
          {tips.map((tip) => (
            <li key={tip.id}>
              <code title={tip.from}>{shorten(tip.from)}</code>
              <strong>{formatAmount(tip.amount)} XLM</strong>
              <time dateTime={tip.createdAt}>
                {new Date(tip.createdAt).toLocaleString()}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
