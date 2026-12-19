/**
 * @file queryKeys.ts
 * @description Stable query key factories for the @stellar-hooks/query hooks.
 * @package @stellar-hooks/query
 * @license MIT
 */

/**
 * Keys for `useStellarAccountQuery`.
 *
 * `all` matches every account query, `byAccount` matches every endpoint for one
 * account, and `detail` matches a single query.
 */
export const stellarAccountKeys = {
  all: ["stellarAccount"] as const,
  byAccount: (publicKey: string | null | undefined) =>
    ["stellarAccount", publicKey] as const,
  detail: (publicKey: string | null | undefined, horizonUrl: string) =>
    ["stellarAccount", publicKey, horizonUrl] as const,
};

/** Keys for `useStellarBalanceQuery`. */
export const stellarBalanceKeys = {
  all: ["stellarBalance"] as const,
  byAccount: (publicKey: string | null | undefined) =>
    ["stellarBalance", publicKey] as const,
  detail: (
    publicKey: string | null | undefined,
    horizonUrl: string,
    assetCode?: string,
    assetIssuer?: string,
  ) => ["stellarBalance", publicKey, horizonUrl, assetCode, assetIssuer] as const,
};

/** Keys for `useLedgerEntryQuery`. */
export const ledgerEntryKeys = {
  all: ["ledgerEntry"] as const,
  detail: (ledgerKeyXdr: string | null | undefined, sorobanRpcUrl: string) =>
    ["ledgerEntry", ledgerKeyXdr, sorobanRpcUrl] as const,
};

/** Mutation keys for `useFreighterQuery`. */
export const freighterKeys = {
  all: ["freighter"] as const,
  connect: () => ["freighter", "connect"] as const,
};

/** All query key factories, grouped by data domain. */
export const stellarKeys = {
  account: stellarAccountKeys,
  balance: stellarBalanceKeys,
  ledgerEntry: ledgerEntryKeys,
  freighter: freighterKeys,
} as const;
