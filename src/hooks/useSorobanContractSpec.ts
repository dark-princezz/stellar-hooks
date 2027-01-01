/**
 * @file useSorobanContractSpec.ts
 * @description Hook for fetching and parsing a deployed Soroban contract's spec/interface.
 * @package stellar-hooks
 * @license MIT
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { cereal, xdr } from "@stellar/stellar-sdk";
import { useStellarContext } from "../context";
import { createRpcServer } from "../utils/serverFactory";
import type { StellarContractId } from "../types";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ContractSpecEntry {
  name: string;
  inputs: Array<{ name: string; type: string }>;
  outputs: string[];
}

export interface ContractSpecEvent {
  name: string;
  topics: string[];
}

export interface ContractSpec {
  /** Parsed contract function signatures */
  entries: ContractSpecEntry[];
  /** Event schemas. Always empty: this SDK version cannot decode event entries. */
  events: ContractSpecEvent[];
  /** Raw WASM binary of the deployed contract, or null if unavailable */
  rawWasm: Uint8Array | null;
  /** Raw contract spec XDR entries as returned by the RPC */
  rawSpecEntries: xdr.ScSpecEntry[];
}

export interface UseSorobanContractSpecReturn {
  /** The parsed contract spec, or null if not yet loaded */
  spec: ContractSpec | null;
  /** `true` while the initial fetch is in flight */
  isLoading: boolean;
  /** Most recent fetch error, or `null` */
  error: Error | null;
  /** Manually trigger a re-fetch of the contract spec */
  refetch: () => void;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** "scSpecTypeU32" → "u32" */
function typeName(type: xdr.ScSpecTypeDef): string {
  return type.switch().name.replace(/^scSpecType/, "").toLowerCase();
}

/** Unsigned LEB128, as used for WASM section and name lengths. */
function readLeb128(bytes: Uint8Array, offset: number): { value: number; next: number } {
  let value = 0;
  let shift = 0;
  let next = offset;
  while (next < bytes.length) {
    const byte = bytes[next++]!;
    value += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
  }
  return { value, next };
}

/** Returns the `contractspecv0` custom section without compiling the module. */
function findSpecSection(wasm: Uint8Array): Uint8Array | null {
  let pos = 8; // magic + version
  while (pos < wasm.length) {
    const id = wasm[pos];
    const size = readLeb128(wasm, pos + 1);
    const end = size.next + size.value;
    if (id === 0) {
      const length = readLeb128(wasm, size.next);
      const start = length.next + length.value;
      const name = new TextDecoder().decode(wasm.subarray(length.next, start));
      if (name === "contractspecv0") return wasm.subarray(start, end);
    }
    pos = end;
  }
  return null;
}

/** Parse the function signatures out of a contract's WASM binary. */
export function parseContractWasm(wasm: Uint8Array): ContractSpec {
  const rawSpecEntries: xdr.ScSpecEntry[] = [];
  const section = findSpecSection(wasm);
  if (section) {
    // The section is a plain stream of XDR entries, with no length prefixes.
    const reader = new cereal.XdrReader(Buffer.from(section));
    while (!reader.eof) {
      // The SDK typings declare `read` as taking a Buffer; it takes a reader.
      rawSpecEntries.push(xdr.ScSpecEntry.read(reader as unknown as Buffer));
    }
  }

  const functionKind = xdr.ScSpecEntryKind.scSpecEntryFunctionV0().value;
  const entries = rawSpecEntries
    .filter((entry) => entry.switch().value === functionKind)
    .map((entry) => {
      const fn = entry.functionV0();
      return {
        name: fn.name().toString(),
        inputs: fn.inputs().map((input) => ({
          name: input.name().toString(),
          type: typeName(input.type()),
        })),
        outputs: fn.outputs().map(typeName),
      };
    });

  return { entries, events: [], rawWasm: wasm, rawSpecEntries };
}

// ─── Hook ────────────────────────────────────────────────────────────────────

/**
 * Fetches and parses a deployed Soroban contract's specification (WASM metadata).
 *
 * Retrieves the contract's spec entries (function signatures, event schemas)
 * and raw WASM bytecode from the Soroban RPC, then parses them into a
 * structured format.
 *
 * @param contractId - The Stellar contract address (C...)
 * @param options - Optional configuration
 * @returns Contract spec data, loading state, and refetch function
 *
 * @example
 * ```tsx
 * const { spec, isLoading, error, refetch } = useSorobanContractSpec("C...");
 * if (spec) {
 *   spec.entries.forEach(fn => console.log(fn.name, fn.inputs, fn.outputs));
 * }
 * ```
 */
export function useSorobanContractSpec(
  contractId: StellarContractId,
  options?: { enabled?: boolean },
): UseSorobanContractSpecReturn {
  const { config } = useStellarContext();
  const configRef = useRef(config);
  configRef.current = config;
  const [spec, setSpec] = useState<ContractSpec | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const isMountedRef = useRef(true);

  const fetchSpec = useCallback(async () => {
    if (options?.enabled === false) return;

    setIsLoading(true);
    setError(null);

    try {
      const server = createRpcServer(configRef.current);
      const wasm = await server.getContractWasmByContractId(contractId);
      const parsed = parseContractWasm(new Uint8Array(wasm));
      if (isMountedRef.current) setSpec(parsed);
    } catch (err) {
      if (isMountedRef.current) {
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    } finally {
      if (isMountedRef.current) setIsLoading(false);
    }
  }, [contractId, config.sorobanRpcUrl, options?.enabled]);

  useEffect(() => {
    isMountedRef.current = true;
    void fetchSpec();
    return () => {
      isMountedRef.current = false;
    };
  }, [fetchSpec]);

  return { spec, isLoading, error, refetch: fetchSpec };
}
