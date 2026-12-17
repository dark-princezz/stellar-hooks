import React from "react";
import ReactDOM from "react-dom/client";
import { StellarProvider } from "stellar-hooks";
import { TokenLaunch } from "./TokenLaunch";
import "./index.css";

const code = (import.meta.env.VITE_TOKEN_CODE as string | undefined) || "LAUNCH";
const issuer = import.meta.env.VITE_TOKEN_ISSUER as string | undefined;
const priceXlm = Number(import.meta.env.VITE_TOKEN_PRICE_XLM || "0.5");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <StellarProvider network="testnet">
      {issuer && priceXlm > 0 ? (
        <TokenLaunch token={{ code, issuer, priceXlm }} />
      ) : (
        <p role="alert">
          Set <code>VITE_TOKEN_ISSUER</code> and a positive{" "}
          <code>VITE_TOKEN_PRICE_XLM</code> in <code>.env.local</code>. See the README
          for how to issue a testnet token.
        </p>
      )}
    </StellarProvider>
  </React.StrictMode>,
);
