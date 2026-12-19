export interface WalletAdapter { id: string; connect: () => Promise<{ publicKey: string }>; }
export async function loadOptionalWalletSdk<T>(pkg: string): Promise<T> { try { return (await import(pkg)) as T; } catch (e) { throw new Error(`Optional wallet SDK ${pkg} is not installed`, { cause: e }); } }
