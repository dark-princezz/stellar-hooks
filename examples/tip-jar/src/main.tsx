import React from "react";
import ReactDOM from "react-dom/client";
import { StellarProvider } from "stellar-hooks";
import { TipJar } from "./TipJar";
import "./index.css";

const recipient = import.meta.env.VITE_TIP_RECIPIENT as string | undefined;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <StellarProvider network="testnet">
      <main className="page">
        {recipient ? (
          <TipJar recipient={recipient} title="Buy me a coffee" />
        ) : (
          <p role="alert">
            Set <code>VITE_TIP_RECIPIENT</code> in <code>.env.local</code> to the
            account that should receive tips.
          </p>
        )}
      </main>
    </StellarProvider>
  </React.StrictMode>,
);
