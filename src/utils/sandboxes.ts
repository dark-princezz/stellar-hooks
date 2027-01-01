/**
 * @file sandboxes.ts
 * @description One-click CodeSandbox and StackBlitz template generator for stellar-hooks.
 * @package stellar-hooks
 * @license MIT
 */

export interface HookSandboxInfo {
  name: string;
  category: "wallet" | "account" | "soroban" | "transaction" | "utility";
  stackblitzUrl: string;
  codesandboxUrl: string;
  examplePath: string;
}

export const HOOK_SANDBOXES: Record<string, HookSandboxInfo> = {
  tryOnline: {
    name: "Try Online Sandbox",
    category: "utility",
    examplePath: "examples/try-online/src/App.tsx",
    stackblitzUrl: `https://stackblitz.com/github/dark-princezz/stellar-hooks/tree/main/examples/try-online`,
    codesandboxUrl: `https://codesandbox.io/s/github/dark-princezz/stellar-hooks/tree/main/examples/try-online`,
  },
  multisigSigningFlow: {
    name: "Multisig Signing Flow",
    category: "utility",
    examplePath: "examples/multisig-signing-flow/src/App.tsx",
    stackblitzUrl: `https://stackblitz.com/github/dark-princezz/stellar-hooks/tree/main/examples/multisig-signing-flow`,
    codesandboxUrl: `https://codesandbox.io/s/github/dark-princezz/stellar-hooks/tree/main/examples/multisig-signing-flow`,
  },
};

/**
 * Get 1-click CodeSandbox and StackBlitz URLs for a sandbox, e.g. "tryOnline".
 */
export function getSandboxUrls(hookName: string): { stackblitzUrl: string; codesandboxUrl: string } | null {
  const sandbox = HOOK_SANDBOXES[hookName];
  if (!sandbox) return null;
  return {
    stackblitzUrl: sandbox.stackblitzUrl,
    codesandboxUrl: sandbox.codesandboxUrl,
  };
}
