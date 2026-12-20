import { describe, expect, it } from "vitest";
import { xdr } from "@stellar/stellar-sdk";
import { SpecError } from "./errors";
import { parseContractSpec, parseType, readContractSpec, typeToString } from "./spec";
import { extractContractSpecSection, specEntriesFromWasm } from "./wasm";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const TOKEN_SPEC = [
  { type: "function", name: "balance", inputs: [{ name: "id", type: "address" }], outputs: ["i128"] },
  { type: "function", name: "transfer", inputs: [{ name: "from", type: "address" }, { name: "to", type: "address" }, { name: "amount", type: "i128" }], outputs: [] },
  {
    type: "udt",
    name: "Config",
    struct: { fields: [{ name: "admin", type: "address" }, { name: "limit", type: "u32" }] },
  },
  { type: "udt", name: "DataKey", union: { cases: [{ name: "Admin" }, { name: "Balance" }] } },
];

describe("parseType", () => {
  it("parses scalars and aliases", () => {
    expect(parseType("i128")).toEqual({ kind: "scalar", name: "i128" });
    expect(parseType("Address")).toEqual({ kind: "scalar", name: "address" });
    expect(parseType("scSpecTypeU32")).toEqual({ kind: "scalar", name: "u32" });
    expect(parseType("Boolean")).toEqual({ kind: "scalar", name: "bool" });
  });

  it("parses containers", () => {
    expect(typeToString(parseType("Vec<Address>"))).toBe("vec<address>");
    expect(typeToString(parseType("option< vec< i128 > >"))).toBe("option<vec<i128>>");
    expect(typeToString(parseType("map<Symbol,u32>"))).toBe("map<symbol,u32>");
    expect(typeToString(parseType("tuple<u32,address>"))).toBe("tuple<u32,address>");
    expect(typeToString(parseType("result<u32,symbol>"))).toBe("result<u32,symbol>");
  });

  it("parses bytesN sizes", () => {
    expect(typeToString(parseType("bytesN<32>"))).toBe("bytes_n:32");
    expect(typeToString(parseType("BytesN(12)"))).toBe("bytes_n:12");
  });

  it("treats unknown identifiers as UDTs", () => {
    expect(parseType("MyStruct")).toEqual({ kind: "udt", name: "MyStruct" });
    expect(typeToString(parseType("udt<MyStruct>"))).toBe("udt:MyStruct");
  });

  it("rejects malformed types", () => {
    expect(() => parseType("vec<address")).toThrow(SpecError);
    expect(() => parseType("map<u32>")).toThrow(/expects 2 type argument/);
  });
});

describe("parseContractSpec", () => {
  it("normalizes an array of spec entries", () => {
    const spec = parseContractSpec(TOKEN_SPEC);
    expect(spec.functions.map((fn) => fn.name)).toEqual(["balance", "transfer"]);
    expect(spec.functions[0]?.outputs).toEqual([{ kind: "scalar", name: "i128" }]);
    expect(spec.structs[0]).toEqual({
      name: "Config",
      fields: [
        { name: "admin", type: { kind: "scalar", name: "address" } },
        { name: "limit", type: { kind: "scalar", name: "u32" } },
      ],
    });
    expect(spec.udts).toEqual([{ name: "DataKey", kind: "union", cases: ["Admin", "Balance"] }]);
  });

  it("accepts an object with a functions map", () => {
    const spec = parseContractSpec({
      name: "counter",
      functions: {
        get: { inputs: [], outputs: [{ type: "u32" }] },
        increment: { inputs: [{ name: "by", type: "u32" }], outputs: [] },
      },
    });

    expect(spec.name).toBe("counter");
    expect(spec.functions.map((fn) => fn.name)).toEqual(["get", "increment"]);
  });

  it("accepts a document grouped by entry kind", () => {
    const spec = parseContractSpec({
      functions: [{ name: "balance", inputs: [{ name: "id", type: "address" }], outputs: ["i128"] }],
      structs: [{ name: "Config", fields: [{ name: "admin", type: "address" }] }],
      unions: [{ name: "Key", cases: [{ name: "Admin" }, { name: "Balance" }] }],
      enums: [{ name: "Status", cases: [{ name: "Open" }] }],
    });

    expect(spec.functions.map((fn) => fn.name)).toEqual(["balance"]);
    expect(spec.structs).toEqual([
      { name: "Config", fields: [{ name: "admin", type: { kind: "scalar", name: "address" } }] },
    ]);
    expect(spec.udts).toEqual([
      { name: "Key", kind: "union", cases: ["Admin", "Balance"] },
      { name: "Status", kind: "enum", cases: ["Open"] },
    ]);
  });

  it("accepts entries nested under spec", () => {
    const spec = parseContractSpec({ spec: TOKEN_SPEC });
    expect(spec.functions).toHaveLength(2);
  });

  it("names positional inputs when the spec omits them", () => {
    const spec = parseContractSpec([{ type: "function", name: "ping", inputs: ["u32"], outputs: [] }]);
    expect(spec.functions[0]?.inputs).toEqual([
      { name: "arg0", type: { kind: "scalar", name: "u32" }, doc: null },
    ]);
  });

  it("rejects documents without functions", () => {
    expect(() => parseContractSpec([])).toThrow(/no contract functions/);
    expect(() => parseContractSpec({ hello: "world" })).toThrow(SpecError);
  });
});

// ─── WASM fixtures ────────────────────────────────────────────────────────────

function leb128(value: number): Buffer {
  const bytes: number[] = [];
  let remaining = value;
  do {
    let byte = remaining & 0x7f;
    remaining >>>= 7;
    if (remaining !== 0) byte |= 0x80;
    bytes.push(byte);
  } while (remaining !== 0);
  return Buffer.from(bytes);
}

function customSection(name: string, payload: Buffer): Buffer {
  const encodedName = Buffer.from(name, "utf8");
  const body = Buffer.concat([leb128(encodedName.length), encodedName, payload]);
  return Buffer.concat([Buffer.from([0]), leb128(body.length), body]);
}

function wasmModule(sections: Buffer[]): Buffer {
  return Buffer.concat([Buffer.from([0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0]), ...sections]);
}

function buildSpecSection(): Buffer {
  const balance = xdr.ScSpecEntry.scSpecEntryFunctionV0(
    new xdr.ScSpecFunctionV0({
      name: "balance",
      inputs: [
        new xdr.ScSpecFunctionInputV0({
          name: "id",
          doc: "",
          type: xdr.ScSpecTypeDef.scSpecTypeAddress(),
        }),
      ],
      outputs: [xdr.ScSpecTypeDef.scSpecTypeI128()],
      doc: "",
    }),
  );

  const config = xdr.ScSpecEntry.scSpecEntryUdtStructV0(
    new xdr.ScSpecUdtStructV0({
      name: "Config",
      lib: "",
      doc: "",
      fields: [
        new xdr.ScSpecUdtStructFieldV0({
          name: "admin",
          doc: "",
          type: xdr.ScSpecTypeDef.scSpecTypeAddress(),
        }),
      ],
    }),
  );

  return Buffer.concat([balance.toXDR(), config.toXDR()]);
}

describe("WASM specs", () => {
  it("extracts the contractspecv0 custom section", () => {
    const section = buildSpecSection();
    const module = wasmModule([
      customSection("contractenvmetav0", Buffer.from([1, 2, 3])),
      customSection("contractspecv0", section),
    ]);

    const extracted = extractContractSpecSection(module);
    expect(extracted && Buffer.from(extracted).equals(section)).toBe(true);
  });

  it("returns null when the module has no spec section", () => {
    expect(extractContractSpecSection(wasmModule([]))).toBeNull();
  });

  it("rejects non-WASM input", () => {
    expect(() => extractContractSpecSection(Buffer.from("nope"))).toThrow(/WebAssembly/);
  });

  it("decodes every spec entry", () => {
    const module = wasmModule([customSection("contractspecv0", buildSpecSection())]);
    const documents = specEntriesFromWasm(module) as Array<Record<string, unknown>>;

    expect(documents).toHaveLength(2);
    expect(documents[0]).toMatchObject({
      type: "function",
      name: "balance",
      inputs: [{ name: "id", type: "address" }],
      outputs: ["i128"],
    });
    expect(documents[1]).toMatchObject({ type: "udt", name: "Config" });
  });

  it("reads a .wasm spec from disk", () => {
    const directory = mkdtempSync(path.join(tmpdir(), "stellar-hooks-codegen-wasm-"));
    try {
      const wasmPath = path.join(directory, "token.wasm");
      writeFileSync(wasmPath, wasmModule([customSection("contractspecv0", buildSpecSection())]));

      const spec = readContractSpec(wasmPath);
      expect(spec.functions.map((fn) => fn.name)).toEqual(["balance"]);
      expect(spec.structs.map((struct) => struct.name)).toEqual(["Config"]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("reports modules without a spec section", () => {
    const directory = mkdtempSync(path.join(tmpdir(), "stellar-hooks-codegen-wasm-"));
    try {
      const wasmPath = path.join(directory, "empty.wasm");
      writeFileSync(wasmPath, wasmModule([]));
      expect(() => readContractSpec(wasmPath)).toThrow(/contractspecv0/);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
