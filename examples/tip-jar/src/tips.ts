import { buildSep7PayUri } from "stellar-hooks";

/** The Horizon operation fields the tip feed reads. */
export interface TipOperation {
  id: string;
  type: string;
  created_at: string;
  transaction_hash: string;
  // payment
  from?: string;
  to?: string;
  amount?: string;
  asset_type?: string;
  // create_account (the first payment to an unfunded account)
  funder?: string;
  account?: string;
  starting_balance?: string;
}

export interface Tip {
  id: string;
  from: string;
  amount: string;
  createdAt: string;
  transactionHash: string;
}

/** A positive amount with at most 7 decimals, the precision Stellar supports. */
export function isValidTipAmount(amount: string): boolean {
  return /^\d+(\.\d{1,7})?$/.test(amount) && Number(amount) > 0;
}

/** Build a SEP-7 link that opens a wallet with the tip filled in. */
export function buildTipLink(params: {
  recipient: string;
  amount: string;
  memo: string;
  networkPassphrase: string;
}): string {
  const uri = buildSep7PayUri({
    destination: params.recipient,
    amount: params.amount,
    ...(params.memo && { memo: params.memo }),
    networkPassphrase: params.networkPassphrase,
  });
  // URLSearchParams writes spaces as "+", which some wallets show literally.
  const queryStart = uri.indexOf("?");
  return uri.slice(0, queryStart) + uri.slice(queryStart).replace(/\+/g, "%20");
}

/** Keep only incoming XLM payments, in the order Horizon returned them. */
export function toTips(operations: TipOperation[], recipient: string): Tip[] {
  const tips: Tip[] = [];
  for (const op of operations) {
    const base = {
      id: op.id,
      createdAt: op.created_at,
      transactionHash: op.transaction_hash,
    };
    if (
      op.type === "payment" &&
      op.asset_type === "native" &&
      op.to === recipient &&
      op.from !== undefined &&
      op.from !== recipient &&
      op.amount !== undefined
    ) {
      tips.push({ ...base, from: op.from, amount: op.amount });
    } else if (
      op.type === "create_account" &&
      op.account === recipient &&
      op.funder !== undefined &&
      op.starting_balance !== undefined
    ) {
      tips.push({ ...base, from: op.funder, amount: op.starting_balance });
    }
  }
  return tips;
}
