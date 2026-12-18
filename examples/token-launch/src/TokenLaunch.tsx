import React, { useMemo, useState } from "react";
import {
  useFreighter,
  usePathPayment,
  useStellarAccount,
  useTrustline,
} from "stellar-hooks";

export interface LaunchToken {
  code: string;
  issuer: string;
  /** Expected price of one token in XLM. */
  priceXlm: number;
}

/** The library's validated public key type. */
type PublicKey = NonNullable<ReturnType<typeof useFreighter>["publicKey"]>;

/** Extra XLM the buyer agrees to spend if the price moves before submission. */
const SLIPPAGE = 0.01;

const NATIVE = { type: "native" } as const;

const errorMessage = (err: unknown) => {
  if (err instanceof Error) return err.message;
  if (typeof err === "object" && err !== null && "message" in err) {
    return String(err.message);
  }
  return String(err);
};

export const isValidAmount = (amount: string) =>
  /^\d+(\.\d{1,7})?$/.test(amount) && Number(amount) > 0;

export const maxCostXlm = (amount: string, priceXlm: number) =>
  (Number(amount) * priceXlm * (1 + SLIPPAGE)).toFixed(7);

type StepState = "todo" | "current" | "done";

const STEP_LABEL: Record<StepState, string> = {
  todo: "Not started",
  current: "In progress",
  done: "Done",
};

function Step({
  title,
  state,
  children,
}: {
  title: string;
  state: StepState;
  children?: React.ReactNode;
}) {
  return (
    <li className={`step ${state}`} aria-current={state === "current" ? "step" : undefined}>
      <h2>
        {title} <span className="step-state">{STEP_LABEL[state]}</span>
      </h2>
      {children}
    </li>
  );
}

export function TokenLaunch({ token }: { token: LaunchToken }) {
  const wallet = useFreighter();
  const connected = wallet.isConnected && wallet.publicKey !== null;

  return (
    <main className="launch">
      <h1>Get {token.code}</h1>
      <p className="muted">
        Issued by <code>{token.issuer}</code>. Anyone can issue a token with any code,
        so check that this is the issuer you expect.
      </p>

      <ol className="steps">
        <Step title="Connect your wallet" state={connected ? "done" : "current"}>
          {connected ? (
            <p>
              Connected as <code>{wallet.publicKey}</code>
            </p>
          ) : wallet.isLoading ? (
            <p role="status">Checking for Freighter…</p>
          ) : wallet.isInstalled ? (
            <button onClick={() => void wallet.connect()}>Connect Freighter</button>
          ) : (
            <p>
              Freighter was not detected.{" "}
              <a href="https://freighter.app" target="_blank" rel="noreferrer">
                Install Freighter
              </a>{" "}
              and reload this page.
            </p>
          )}
          {wallet.error && <p role="alert">{wallet.error.message}</p>}
          {wallet.networkPassphraseMismatch && (
            <p role="alert">{wallet.networkPassphraseWarning}</p>
          )}
        </Step>

        {connected && !wallet.networkPassphraseMismatch ? (
          // Mounted only after connecting: every hook that signs reads the wallet
          // when it mounts, so mounting earlier would leave it without a key.
          <OnboardingSteps
            key={wallet.publicKey}
            token={token}
            publicKey={wallet.publicKey as PublicKey}
          />
        ) : (
          <>
            <Step title={`Add a ${token.code} trustline`} state="todo" />
            <Step title={`Buy ${token.code}`} state="todo" />
          </>
        )}
      </ol>
    </main>
  );
}

function OnboardingSteps({ token, publicKey }: { token: LaunchToken; publicKey: PublicKey }) {
  const { code, issuer, priceXlm } = token;
  const [amount, setAmount] = useState("10");
  // Covers the whole action, including wallet approval, which happens before the
  // transaction hooks start reporting a status.
  const [pending, setPending] = useState<"trustline" | "purchase" | null>(null);
  const [failure, setFailure] = useState<{
    step: "trustline" | "purchase";
    message: string;
  } | null>(null);

  const account = useStellarAccount(publicKey);
  const trust = useTrustline({ publicKey, code, issuer });

  const destAsset = useMemo(() => ({ type: "credit" as const, code, issuer }), [code, issuer]);
  const amountIsValid = isValidAmount(amount);
  const maxCost = amountIsValid ? maxCostXlm(amount, priceXlm) : "0";
  // Strict receive fills completely or fails, so a success means the buyer has the tokens.
  const purchase = usePathPayment({
    mode: "strict-receive",
    sendAsset: NATIVE,
    sendAmount: maxCost,
    destination: publicKey,
    destAsset,
    destMin: amount,
  });

  const trustline = account.data?.balances.find(
    (balance) => balance.assetCode === code && balance.assetIssuer === issuer,
  );
  // Horizon can lag behind the confirmed transaction, so trust the hook as well.
  const hasTrustline = trustline !== undefined || trust.isSuccess;

  const run = async (step: "trustline" | "purchase", action: () => Promise<void>) => {
    setPending(step);
    setFailure(null);
    try {
      await action();
      await account.refetch();
    } catch (err) {
      setFailure({ step, message: errorMessage(err) });
    } finally {
      setPending(null);
    }
  };

  const trustError =
    failure?.step === "trustline" ? failure.message : trust.error && errorMessage(trust.error);
  const purchaseError =
    failure?.step === "purchase"
      ? failure.message
      : purchase.error && errorMessage(purchase.error);

  return (
    <>
      <Step title={`Add a ${code} trustline`} state={hasTrustline ? "done" : "current"}>
        {hasTrustline ? (
          <p>Your account can hold {code}.</p>
        ) : account.error ? (
          <>
            <p role="alert">
              Could not load your account: {account.error.message}. New accounts must be
              funded with XLM first.
            </p>
            <button onClick={() => void account.refetch()}>Try again</button>
          </>
        ) : !account.data ? (
          <p role="status">Checking your trustlines…</p>
        ) : (
          <>
            <p>
              Stellar accounts choose which tokens they accept. Adding a trustline reserves
              0.5 XLM, which you get back if you remove it later.
            </p>
            <button
              disabled={pending !== null}
              onClick={() => void run("trustline", () => trust.changeTrust())}
            >
              {pending === "trustline" ? "Adding trustline…" : "Add trustline"}
            </button>
            {pending === "trustline" && (
              <p role="status">Approve the request in Freighter, then wait a few seconds.</p>
            )}
            {pending !== "trustline" && trustError && <p role="alert">{trustError}</p>}
          </>
        )}
      </Step>

      <Step
        title={`Buy ${code}`}
        state={purchase.isSuccess ? "done" : hasTrustline ? "current" : "todo"}
      >
        {hasTrustline && (
          <>
            <p>
              Your balance: {trustline?.balance ?? "0"} {code}
            </p>
            <form
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                void run("purchase", purchase.submit);
              }}
            >
              <label>
                Amount of {code}
                <input
                  inputMode="decimal"
                  value={amount}
                  disabled={pending !== null}
                  onChange={(event) => {
                    setAmount(event.target.value.trim());
                    setFailure(null);
                    purchase.reset();
                  }}
                />
              </label>
              <p className="muted">
                {amountIsValid
                  ? `You will pay at most ${maxCost} XLM, plus the network fee.`
                  : "Enter an amount above 0 with at most 7 decimals."}
              </p>
              <button type="submit" disabled={!amountIsValid || pending !== null}>
                {pending === "purchase" ? "Buying…" : `Buy ${code}`}
              </button>
            </form>
            {pending === "purchase" && (
              <p role="status">Approve the request in Freighter, then wait a few seconds.</p>
            )}
            {pending !== "purchase" && purchaseError && <p role="alert">{purchaseError}</p>}
            {pending === null && purchase.isSuccess && (
              <p role="status">
                You received {amount} {code}. Transaction: <code>{purchase.hash}</code>
              </p>
            )}
          </>
        )}
      </Step>
    </>
  );
}
