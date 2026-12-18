/**
 * Batch recipient payout example (#1334).
 *
 * Paste or upload `address,amount[,memo]` batches, review validation issues,
 * and submit chunked multi-operation transactions through
 * `useMultiOperationTransaction`. Each recipient row reports its own
 * pending / submitted / confirmed / failed status with the transaction hash
 * or error message.
 */
import { useCallback, useMemo, useRef, useState } from "react";
import { Asset, Operation } from "@stellar/stellar-sdk";
import {
  PAYOUT_MAX_OPERATIONS_PER_TX,
  StellarProvider,
  chunkPayoutRecipients,
  parsePayoutBatch,
  totalPayoutAmount,
  useFreighter,
  useMultiOperationTransaction,
} from "stellar-hooks";
import type { MultiOperationInput, PayoutRecipient } from "stellar-hooks";

export type RecipientStatus = "pending" | "submitted" | "confirmed" | "failed";

const PLACEHOLDER = "GAAA...,10.5,june payout\nGBBB...,3";

function markLines(
  lines: readonly number[],
  status: RecipientStatus,
  previous: Record<number, RecipientStatus>,
): Record<number, RecipientStatus> {
  const next = { ...previous };
  for (const line of lines) next[line] = status;
  return next;
}

export function BatchPayoutDemo() {
  const [inputText, setInputText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [chunkSize, setChunkSize] = useState(PAYOUT_MAX_OPERATIONS_PER_TX);
  const [statuses, setStatuses] = useState<Record<number, RecipientStatus>>({});
  const [hashes, setHashes] = useState<Record<number, string>>({});
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);

  const { isInstalled, isConnected, publicKey, connect, disconnect } = useFreighter();

  const parsed = useMemo(() => parsePayoutBatch(inputText), [inputText]);
  const chunks = useMemo(
    () => chunkPayoutRecipients(parsed.recipients, chunkSize),
    [parsed.recipients, chunkSize],
  );

  const activeChunkRef = useRef<readonly number[]>([]);

  const tx = useMultiOperationTransaction({
    memo: "batch payout",
    onSuccess: useCallback((hash: string) => {
      const lines = activeChunkRef.current;
      setStatuses((prev) => markLines(lines, "confirmed", prev));
      setHashes((prev) => {
        const next = { ...prev };
        for (const line of lines) next[line] = hash;
        return next;
      });
    }, []),
    onError: useCallback((error: { message?: string } | Error) => {
      const lines = activeChunkRef.current;
      const message = error instanceof Error ? error.message : String(error?.message ?? error);
      setStatuses((prev) => markLines(lines, "failed", prev));
      setRowErrors((prev) => {
        const next = { ...prev };
        for (const line of lines) next[line] = message;
        return next;
      });
    }, []),
  });

  const handleFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setInputText(text);
    setFileName(file.name);
    setStatuses({});
    setHashes({});
    setRowErrors({});
    setSummary(null);
  }, []);

  const handleSubmit = useCallback(async () => {
    if (busy || !publicKey || parsed.recipients.length === 0) return;

    setBusy(true);
    setSummary(null);
    setStatuses(markLines(parsed.recipients.map((r) => r.line), "pending", {}));
    setHashes({});
    setRowErrors({});

    try {
      for (const chunk of chunks) {
        const lines = chunk.map((recipient: PayoutRecipient) => recipient.line);
        activeChunkRef.current = lines;
        setStatuses((prev) => markLines(lines, "submitted", prev));

        const operations: MultiOperationInput[] = chunk.map((recipient) =>
          Operation.payment({
            destination: recipient.address,
            asset: Asset.native(),
            amount: recipient.amount,
          }),
        );

        await tx.submit(operations);
        setStatuses((prev) => markLines(lines, "confirmed", prev));
      }
      setSummary(
        `Submitted ${parsed.recipients.length} payout(s) across ${chunks.length} transaction(s).`,
      );
    } catch (error) {
      setSummary(`Batch payout stopped: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      activeChunkRef.current = [];
      setBusy(false);
    }
  }, [busy, chunks, parsed.recipients, publicKey, tx]);

  if (!isInstalled) {
    return (
      <div className="container">
        <div className="card">
          <h2>Freighter Not Detected</h2>
          <p>Install the Freighter wallet extension to sign batch payout transactions.</p>
          <a className="button" href="https://freighter.app" target="_blank" rel="noopener noreferrer">
            Install Freighter
          </a>
        </div>
      </div>
    );
  }

  if (!isConnected) {
    return (
      <div className="container">
        <div className="card">
          <h2>Connect Your Wallet</h2>
          <p>Connect Freighter to send batch payouts on Stellar testnet.</p>
          <button className="button primary" onClick={connect}>Connect Freighter</button>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="card">
        <div className="header">
          <h2>Batch Recipient Payouts</h2>
          <button className="button secondary" onClick={disconnect}>Disconnect</button>
        </div>

        <div className="form">
          <div className="field">
            <label htmlFor="payout-input">Recipients (address,amount[,memo])</label>
            <textarea
              id="payout-input"
              data-testid="payout-input"
              placeholder={PLACEHOLDER}
              value={inputText}
              onChange={(event) => {
                setInputText(event.target.value);
                setFileName(null);
                setStatuses({});
                setHashes({});
                setRowErrors({});
              }}
            />
          </div>

          <div className="field">
            <label htmlFor="payout-file">Upload CSV</label>
            <input
              id="payout-file"
              data-testid="payout-file"
              type="file"
              accept=".csv,.txt"
              onChange={(event) => void handleFile(event.target.files?.[0])}
            />
          </div>

          <div className="field">
            <label htmlFor="chunk-size">Operations per transaction (max {PAYOUT_MAX_OPERATIONS_PER_TX})</label>
            <input
              id="chunk-size"
              data-testid="chunk-size"
              type="number"
              min={1}
              max={PAYOUT_MAX_OPERATIONS_PER_TX}
              value={chunkSize}
              onChange={(event) => setChunkSize(Math.max(1, Number(event.target.value) || 1))}
            />
          </div>

          <button
            className="button primary"
            data-testid="submit-batch"
            disabled={busy || parsed.recipients.length === 0}
            onClick={() => void handleSubmit()}
          >
            {busy ? "Submitting…" : "Send Batch Payout"}
          </button>
        </div>

        <div className="summary" data-testid="payout-summary">
          <span>Valid recipients: {parsed.recipients.length}</span>
          <span>Issues: {parsed.issues.length}</span>
          <span>Transactions: {chunks.length}</span>
          <span>Total: {parsed.recipients.length > 0 ? totalPayoutAmount(parsed.recipients) : "0.0000000"} XLM</span>
          {fileName && <span>File: {fileName}</span>}
        </div>

        {parsed.issues.length > 0 && (
          <div className="issues" data-testid="payout-issues">
            <strong>Validation issues</strong>
            <ul>
              {parsed.issues.map((issue) => (
                <li key={`issue-${issue.line}`} data-testid={`issue-${issue.line}`}>
                  Line {issue.line}: {issue.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {summary && (
          <div className="success" data-testid="payout-result">
            <p>{summary}</p>
          </div>
        )}

        {parsed.recipients.length > 0 && (
          <table className="payout-table" data-testid="payout-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Recipient</th>
                <th>Amount (XLM)</th>
                <th>Memo</th>
                <th>Status</th>
                <th>Transaction / Error</th>
              </tr>
            </thead>
            <tbody>
              {parsed.recipients.map((recipient) => {
                const status = statuses[recipient.line] ?? "pending";
                return (
                  <tr key={`row-${recipient.line}`} data-testid={`row-${recipient.line}`}>
                    <td>{recipient.line}</td>
                    <td className="address">{recipient.address}</td>
                    <td>{recipient.amount}</td>
                    <td>{recipient.memo ?? "—"}</td>
                    <td>
                      <span className={`status status-${status}`} data-testid={`status-${recipient.line}`}>
                        {status}
                      </span>
                    </td>
                    <td className={status === "failed" ? "error" : "hash"} data-testid={`tx-${recipient.line}`}>
                      {status === "failed"
                        ? rowErrors[recipient.line] ?? ""
                        : hashes[recipient.line] ?? "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        <div className="info">
          <p className="public-key">Connected: {publicKey}</p>
          <p>Network: Testnet</p>
        </div>
      </div>
    </div>
  );
}

function App() {
  return (
    <StellarProvider network="testnet">
      <div className="app">
        <header>
          <h1>Stellar Hooks</h1>
          <p>Batch Payout Example</p>
        </header>
        <BatchPayoutDemo />
      </div>
    </StellarProvider>
  );
}

export default App;
