import { describe, it, expect, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { xdr } from "@stellar/stellar-sdk";

const getWasm = vi.hoisted(() => vi.fn());
vi.mock("../utils/serverFactory", () => ({
  createRpcServer: () => ({ getContractWasmByContractId: getWasm }),
}));
vi.mock("../context", () => ({
  useStellarContext: () => ({ config: { sorobanRpcUrl: "https://rpc.example.com" } }),
}));

import { useSorobanContractSpec, parseContractWasm } from "./useSorobanContractSpec";

function leb(value: number): number[] {
  const out: number[] = [];
  do {
    const byte = value & 0x7f;
    value >>>= 7;
    out.push(value ? byte | 0x80 : byte);
  } while (value);
  return out;
}

/** A real, compilable WASM module holding one `hello(to: symbol) -> u32` spec. */
function contractWasm(): Uint8Array {
  const entry = xdr.ScSpecEntry.scSpecEntryFunctionV0(
    new xdr.ScSpecFunctionV0({
      doc: "d".repeat(200), // forces a multi-byte section length
      name: "hello",
      inputs: [
        new xdr.ScSpecFunctionInputV0({ doc: "", name: "to", type: xdr.ScSpecTypeDef.scSpecTypeSymbol() }),
      ],
      outputs: [xdr.ScSpecTypeDef.scSpecTypeU32()],
    }),
  ).toXDR();
  const name = [...new TextEncoder().encode("contractspecv0")];
  const body = [...leb(name.length), ...name, ...entry];
  return new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 0, ...leb(body.length), ...body]);
}

const expected = [{ name: "hello", inputs: [{ name: "to", type: "symbol" }], outputs: ["u32"] }];

describe("useSorobanContractSpec", () => {
  it("parses function signatures from a WASM binary", () => {
    const wasm = contractWasm();
    expect(WebAssembly.validate(wasm)).toBe(true);
    expect(parseContractWasm(wasm).entries).toEqual(expected);
  });

  it("returns no entries for WASM without a spec", () => {
    expect(parseContractWasm(new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0])).entries).toEqual([]);
  });

  it("fetches once and does not loop on re-render", async () => {
    getWasm.mockResolvedValue(Buffer.from(contractWasm()));
    const { result, rerender } = renderHook(() => useSorobanContractSpec("CABC" as never));
    await waitFor(() => expect(result.current.spec?.entries).toEqual(expected));
    rerender();
    expect(getWasm).toHaveBeenCalledTimes(1);
  });
});
