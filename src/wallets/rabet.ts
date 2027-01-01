import type { WalletAdapter } from "./types";

interface RabetApi {
  connect(): Promise<{ publicKey: string }>;
  sign(xdr: string, opts?: { networkPassphrase?: string }): Promise<string>;
  signMessage(message: string): Promise<{ signature: string }>;
}

interface RabetWindow {
  rabet?: RabetApi;
}

function getRabetApi(): RabetApi | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as RabetWindow).rabet ?? null;
}

export function createRabetAdapter(): WalletAdapter {
  return {
    id: "rabet",
    name: "Rabet",
    meta: {
      name: "Rabet",
      description: "Non-custodial Stellar browser extension wallet with DEX support.",
      iconUrl: "https://rabet.io/img/rabet-logo.svg",
      installUrl: "https://rabet.io/download",
      supportsSignMessage: true,
      supportsSignAuthEntry: false,
    },

    isInstalled(): boolean {
      return getRabetApi() !== null;
    },

    async connect(): Promise<string> {
      const api = getRabetApi();
      if (!api) throw new Error("Rabet extension is not installed");
      const { publicKey } = await api.connect();
      if (!publicKey) throw new Error("No public key returned from Rabet");
      return publicKey;
    },

    disconnect(): void {
      // Rabet does not expose a programmatic disconnect
    },

    async signTransaction(xdr: string, opts?: { networkPassphrase?: string }): Promise<string> {
      const api = getRabetApi();
      if (!api) throw new Error("Rabet extension is not installed");
      return api.sign(xdr, opts);
    },

    async signAuthEntry(): Promise<string> {
      throw new Error("Rabet does not implement signAuthEntry: it does not support auth entry signing");
    },

    async signMessage(message: string, _opts?: { accountToSign?: string }): Promise<string> {
      const api = getRabetApi();
      if (!api) throw new Error("Rabet extension is not installed");
      const { signature } = await api.signMessage(message);
      return signature;
    },
  };
}
