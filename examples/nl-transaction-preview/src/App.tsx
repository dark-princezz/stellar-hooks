import { useState } from "react";
import {
  Asset,
  Horizon,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import {
  StellarProvider,
  TransactionPreview,
  useSignTransaction,
} from "stellar-hooks";
import { parseRequest } from "./parseRequest";

const HORIZON = "https://horizon-testnet.stellar.org";

function Demo() {
  const { connect, isConnected, publicKey, signTransaction, isSigning } = useSignTransaction();
  const [text, setText] = useState("");
  const [xdr, setXdr] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Step 1: text -> unsigned transaction. Nothing is signed or submitted here.
  async function propose() {
    setError(null);
    setMessage(null);
    setXdr(null);
    try {
      if (!publicKey) throw new Error("Connect a wallet first.");
      const intent = parseRequest(text);
      const server = new Horizon.Server(HORIZON);
      const account = await server.loadAccount(publicKey);
      const builder = new TransactionBuilder(account, { fee: "100", networkPassphrase: Networks.TESTNET })
        .addOperation(
          Operation.payment({ destination: intent.destination, asset: Asset.native(), amount: intent.amount }),
        )
        .setTimeout(300);
      if (intent.memo) builder.addMemo(Memo.text(intent.memo));
      setXdr(builder.build().toXDR());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  // Step 2: only runs when the human clicks "Approve & sign".
  async function approve() {
    if (!xdr) return;
    setError(null);
    try {
      const signed = await signTransaction(xdr, { networkPassphrase: Networks.TESTNET });
      const tx = TransactionBuilder.fromXDR(signed, Networks.TESTNET);
      const res = await new Horizon.Server(HORIZON).submitTransaction(tx);
      setMessage(`Submitted: ${res.hash}`);
      setXdr(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <main>
      <h1>Natural-language request → preview</h1>
      {!isConnected ? (
        <button onClick={() => void connect()}>Connect wallet</button>
      ) : (
        <p>Connected: {publicKey}</p>
      )}
      <textarea
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Send 5 XLM to GA... memo lunch"
      />
      <button onClick={() => void propose()} disabled={!isConnected || !text}>
        Preview
      </button>
      {xdr && (
        <section>
          <TransactionPreview xdr={xdr} networkPassphrase={Networks.TESTNET} />
          <p>Review the operations above. Nothing has been signed.</p>
          <button onClick={() => void approve()} disabled={isSigning}>
            Approve &amp; sign
          </button>
          <button onClick={() => setXdr(null)}>Reject</button>
        </section>
      )}
      {message && <p>{message}</p>}
      {error && <p className="error">{error}</p>}
    </main>
  );
}

export default function App() {
  return (
    <StellarProvider network="testnet">
      <Demo />
    </StellarProvider>
  );
}
