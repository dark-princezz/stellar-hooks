/**
 * @file spec.ts
 * @description Parsing and normalization of Soroban contract specs (JSON or WASM).
 * @package @stellar-hooks/codegen
 * @license MIT
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { SpecError } from "./errors";
import { specEntriesFromWasm } from "./wasm";

// ─── Type model ───────────────────────────────────────────────────────────────

export const SCALAR_TYPES = [
  "u32",
  "i32",
  "u64",
  "i64",
  "u128",
  "i128",
  "u256",
  "i256",
  "bool",
  "address",
  "string",
  "symbol",
  "bytes",
  "void",
  "val",
  "timepoint",
  "duration",
] as const;

export type ScalarType = (typeof SCALAR_TYPES)[number];

export type SorobanType =
  | { kind: "scalar"; name: ScalarType }
  | { kind: "bytes_n"; size: number }
  | { kind: "vec"; element: SorobanType }
  | { kind: "option"; element: SorobanType }
  | { kind: "map"; key: SorobanType; value: SorobanType }
  | { kind: "tuple"; elements: SorobanType[] }
  | { kind: "result"; ok: SorobanType; err: SorobanType }
  | { kind: "udt"; name: string };

export interface ContractFunctionInput {
  name: string;
  type: SorobanType;
  doc: string | null;
}

export interface ContractFunction {
  name: string;
  inputs: ContractFunctionInput[];
  outputs: SorobanType[];
  doc: string | null;
}

export interface ContractStructField {
  name: string;
  type: SorobanType;
}

export interface ContractStruct {
  name: string;
  fields: ContractStructField[];
}

export interface ContractUdt {
  name: string;
  kind: "union" | "enum" | "error" | "bytes";
  cases: string[];
}

export interface ContractSpec {
  name: string | null;
  functions: ContractFunction[];
  structs: ContractStruct[];
  udts: ContractUdt[];
}

// ─── Type parsing ─────────────────────────────────────────────────────────────

const SCALAR_ALIASES: Record<string, ScalarType> = {
  u32: "u32",
  uint32: "u32",
  i32: "i32",
  int32: "i32",
  u64: "u64",
  uint64: "u64",
  i64: "i64",
  int64: "i64",
  u128: "u128",
  uint128: "u128",
  i128: "i128",
  int128: "i128",
  u256: "u256",
  uint256: "u256",
  i256: "i256",
  int256: "i256",
  bool: "bool",
  boolean: "bool",
  address: "address",
  accountid: "address",
  string: "string",
  symbol: "symbol",
  bytes: "bytes",
  void: "void",
  unit: "void",
  val: "val",
  scval: "val",
  timepoint: "timepoint",
  duration: "duration",
};

class TypeReader {
  private index = 0;

  constructor(private readonly source: string) {}

  parse(): SorobanType {
    const type = this.parseType();
    this.skipWhitespace();
    if (this.index < this.source.length) {
      throw new SpecError(`unexpected token "${this.source.slice(this.index)}" in type "${this.source}"`);
    }
    return type;
  }

  private parseType(): SorobanType {
    this.skipWhitespace();
    const identifier = this.readIdentifier();

    if (identifier.length === 0) {
      throw new SpecError(`unexpected token "${this.source.slice(this.index)}" in type "${this.source}"`);
    }

    const normalized = identifier.toLowerCase().replace(/^scspectype/, "");

    if (normalized === "bytesn" || normalized === "bytes_n") {
      this.skipWhitespace();
      const opener = this.source[this.index];
      const closer = opener === "(" ? ")" : opener === "<" ? ">" : opener === ":" ? null : undefined;
      if (closer === undefined) {
        throw new SpecError(`expected a size for bytesN in type "${this.source}"`);
      }
      if (closer !== null) this.index++;
      this.skipWhitespace();
      const size = this.readIdentifier();
      if (!/^\d+$/.test(size)) {
        throw new SpecError(`expected a numeric size for bytesN in type "${this.source}"`);
      }
      if (closer !== null) {
        this.skipWhitespace();
        if (this.source[this.index] !== closer) {
          throw new SpecError(`expected "${closer}" after bytesN size in type "${this.source}"`);
        }
        this.index++;
      }
      return { kind: "bytes_n", size: Number(size) };
    }

    if (normalized === "udt") {
      const name = this.readTypeArguments()[0];
      if (!name || name.kind !== "udt") {
        throw new SpecError(`expected a UDT name in type "${this.source}"`);
      }
      return name;
    }

    if (normalized === "vec" || normalized === "option" || normalized === "map" || normalized === "tuple" || normalized === "result") {
      const args = this.readTypeArguments();
      return buildContainer(normalized, args, this.source);
    }

    const scalar = SCALAR_ALIASES[normalized];
    if (scalar) return { kind: "scalar", name: scalar };

    return { kind: "udt", name: identifier };
  }

  private readTypeArguments(): SorobanType[] {
    this.skipWhitespace();
    const args: SorobanType[] = [];
    const opener = this.source[this.index];
    if (opener !== "<" && opener !== "(") return args;
    const closer = opener === "<" ? ">" : ")";
    this.index++;

    for (;;) {
      this.skipWhitespace();
      if (this.source[this.index] === closer) {
        this.index++;
        return args;
      }
      args.push(this.parseType());
      this.skipWhitespace();
      if (this.source[this.index] === ",") {
        this.index++;
        continue;
      }
      if (this.source[this.index] === closer) {
        this.index++;
        return args;
      }
      throw new SpecError(`expected "," or "${closer}" in type "${this.source}"`);
    }
  }

  private readIdentifier(): string {
    const start = this.index;
    while (this.index < this.source.length) {
      const char = this.source[this.index] as string;
      if (/[A-Za-z0-9_.:]/.test(char)) {
        this.index++;
      } else {
        break;
      }
    }
    return this.source.slice(start, this.index).replace(/^:/, "");
  }

  private skipWhitespace(): void {
    while (this.index < this.source.length && /\s/.test(this.source[this.index] as string)) {
      this.index++;
    }
  }
}

function buildContainer(kind: string, args: SorobanType[], source: string): SorobanType {
  const expected: Record<string, number[]> = { vec: [1], option: [1], map: [2], result: [2] };
  const allowed = expected[kind] ?? null;

  if (allowed && !allowed.includes(args.length)) {
    throw new SpecError(`"${kind}" expects ${allowed.join(" or ")} type argument(s) in "${source}"`);
  }

  switch (kind) {
    case "vec":
      return { kind: "vec", element: args[0] as SorobanType };
    case "option":
      return { kind: "option", element: args[0] as SorobanType };
    case "map":
      return { kind: "map", key: args[0] as SorobanType, value: args[1] as SorobanType };
    case "result":
      return { kind: "result", ok: args[0] as SorobanType, err: args[1] as SorobanType };
    case "tuple":
      return { kind: "tuple", elements: args };
    default:
      throw new SpecError(`unsupported type constructor "${kind}" in "${source}"`);
  }
}

/** Parses a spec type string such as `vec<address>` or `option<i128>`. */
export function parseType(raw: string): SorobanType {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { kind: "scalar", name: "void" };
  return new TypeReader(trimmed).parse();
}

/** Renders a parsed type back to its canonical string form. */
export function typeToString(type: SorobanType): string {
  switch (type.kind) {
    case "scalar":
      return type.name;
    case "bytes_n":
      return `bytes_n:${type.size}`;
    case "vec":
      return `vec<${typeToString(type.element)}>`;
    case "option":
      return `option<${typeToString(type.element)}>`;
    case "map":
      return `map<${typeToString(type.key)},${typeToString(type.value)}>`;
    case "tuple":
      return `tuple<${type.elements.map(typeToString).join(",")}>`;
    case "result":
      return `result<${typeToString(type.ok)},${typeToString(type.err)}>`;
    case "udt":
      return `udt:${type.name}`;
  }
}

// ─── JSON entry parsing ───────────────────────────────────────────────────────

type RawRecord = Record<string, unknown>;

function isRecord(value: unknown): value is RawRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (Buffer.isBuffer(value)) return value.toString("utf8");
  return null;
}

function readTypeString(value: unknown, source: string): string {
  if (typeof value === "string") return value;
  if (isRecord(value)) {
    const type = readString(value.type) ?? readString(value.name) ?? readString(value.kind);
    if (type) return type;
  }
  throw new SpecError(`could not read a type from ${JSON.stringify(value)} in ${source}`);
}

function readInputs(value: unknown, source: string): ContractFunctionInput[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new SpecError(`"inputs" must be an array in ${source}`);
  }

  return value.map((input, index) => {
    if (typeof input === "string") {
      return { name: `arg${index}`, type: parseType(input), doc: null };
    }
    if (!isRecord(input)) {
      throw new SpecError(`input ${index} must be an object in ${source}`);
    }
    const name = readString(input.name) ?? `arg${index}`;
    return {
      name,
      type: parseType(readTypeString(input.type, source)),
      doc: readString(input.doc),
    };
  });
}

function readOutputs(entry: RawRecord, source: string): SorobanType[] {
  const raw = entry.outputs ?? entry.output ?? entry.results ?? entry.result;
  if (raw === undefined || raw === null) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.map((output) => parseType(readTypeString(output, source)));
}

function readFunction(entry: RawRecord, source: string): ContractFunction {
  const name = readString(entry.name);
  if (!name) {
    throw new SpecError(`function entry is missing a "name" in ${source}`);
  }
  return {
    name,
    inputs: readInputs(entry.inputs, source),
    outputs: readOutputs(entry, source),
    doc: readString(entry.doc),
  };
}

function readStruct(entry: RawRecord, source: string): ContractStruct {
  const name = readString(entry.name);
  if (!name) {
    throw new SpecError(`struct entry is missing a "name" in ${source}`);
  }
  const structBody = isRecord(entry.struct) ? entry.struct : entry;
  const rawFields = structBody.fields;
  if (!Array.isArray(rawFields)) {
    throw new SpecError(`struct "${name}" is missing "fields" in ${source}`);
  }
  return {
    name,
    fields: rawFields.map((field, index) => {
      if (!isRecord(field)) {
        throw new SpecError(`field ${index} of struct "${name}" must be an object in ${source}`);
      }
      const fieldName = readString(field.name) ?? `field${index}`;
      return { name: fieldName, type: parseType(readTypeString(field.type, source)) };
    }),
  };
}

function readCases(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (isRecord(entry) ? readString(entry.name) : readString(entry)))
    .filter((name): name is string => name !== null);
}

function readUdt(entry: RawRecord, source: string): ContractUdt | null {
  const name = readString(entry.name);
  if (!name) {
    throw new SpecError(`UDT entry is missing a "name" in ${source}`);
  }

  if (isRecord(entry.union)) {
    return { name, kind: "union", cases: readCases(entry.union.cases) };
  }
  if (isRecord(entry.enum)) {
    return { name, kind: "enum", cases: readCases(entry.enum.cases) };
  }
  if (isRecord(entry.errorEnum)) {
    return { name, kind: "error", cases: readCases(entry.errorEnum.cases) };
  }
  if (entry.bytes !== undefined) {
    return { name, kind: "bytes", cases: [] };
  }
  return null;
}

const GROUPED_UDT_KEYS = [
  ["structs", "struct"],
  ["unions", "union"],
  ["enums", "enum"],
  ["errorEnums", "errorEnum"],
  ["error_enums", "errorEnum"],
] as const;

function readEntries(raw: unknown, source: string): RawRecord[] {
  if (Array.isArray(raw)) {
    return raw.map((entry, index) => {
      if (!isRecord(entry)) {
        throw new SpecError(`spec entry ${index} must be an object in ${source}`);
      }
      return entry;
    });
  }

  if (isRecord(raw)) {
    const nested = raw.spec ?? raw.entries;
    if (Array.isArray(nested)) return readEntries(nested, source);

    if (isRecord(raw.functions)) {
      return Object.entries(raw.functions).map(([name, body]) => ({
        ...(isRecord(body) ? body : {}),
        type: "function",
        name,
      }));
    }

    if (Array.isArray(raw.functions)) {
      const entries: RawRecord[] = raw.functions.map((entry, index) => {
        if (!isRecord(entry)) {
          throw new SpecError(`function entry ${index} must be an object in ${source}`);
        }
        return { ...entry, type: entry.type ?? "function" };
      });

      for (const [plural, singular] of GROUPED_UDT_KEYS) {
        const list = raw[plural];
        if (!Array.isArray(list)) continue;
        for (const item of list) {
          if (!isRecord(item)) {
            throw new SpecError(`"${plural}" entries must be objects in ${source}`);
          }
          entries.push({ type: "udt", name: item.name, [singular]: item });
        }
      }

      return entries;
    }
  }

  throw new SpecError(
    `expected an array of spec entries, or an object with "spec", "entries" or "functions" in ${source}`,
  );
}

/**
 * Normalizes a parsed spec document into the internal representation.
 *
 * Accepts the JSON emitted by `stellar contract info interface --output json`
 * as well as a hand-written `{ "functions": { ... } }` document.
 */
export function parseContractSpec(raw: unknown, source = "<spec>"): ContractSpec {
  const entries = readEntries(raw, source);

  const spec: ContractSpec = {
    name: isRecord(raw) ? readString(raw.name) : null,
    functions: [],
    structs: [],
    udts: [],
  };

  entries.forEach((entry, index) => {
    const kind = (readString(entry.type) ?? readString(entry.kind) ?? "").toLowerCase();

    if (kind === "function" || (kind === "" && entry.inputs !== undefined)) {
      spec.functions.push(readFunction(entry, source));
      return;
    }

    if (kind === "udt" || kind === "struct" || kind === "error" || kind === "enum") {
      const struct = kind === "struct" || entry.struct !== undefined ? tryReadStruct(entry, source) : null;
      if (struct) {
        spec.structs.push(struct);
        return;
      }
      const udt = readUdt(entry, source);
      if (udt) {
        spec.udts.push(udt);
        return;
      }
      throw new SpecError(`unsupported UDT entry ${index} in ${source}`);
    }

    // Environment metadata and unknown entry kinds are not needed for generation.
  });

  if (spec.functions.length === 0) {
    throw new SpecError(`no contract functions found in ${source}`);
  }

  return spec;
}

function tryReadStruct(entry: RawRecord, source: string): ContractStruct | null {
  const body = isRecord(entry.struct) ? entry.struct : entry;
  if (!Array.isArray(body.fields)) return null;
  return readStruct(entry, source);
}

/** Reads a contract spec from a JSON export or a compiled Soroban `.wasm`. */
export function readContractSpec(filePath: string): ContractSpec {
  const extension = path.extname(filePath).toLowerCase();
  let contents: Buffer;

  try {
    contents = readFileSync(filePath);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new SpecError(`could not read spec: ${message}`, filePath);
  }

  if (extension === ".wasm") {
    return parseContractSpec(specEntriesFromWasm(contents), filePath);
  }

  if (extension !== ".json") {
    throw new SpecError(
      `unsupported spec extension "${extension}"; expected ".json" or ".wasm"`,
      filePath,
    );
  }

  let document: unknown;
  try {
    document = JSON.parse(contents.toString("utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new SpecError(`invalid JSON: ${message}`, filePath);
  }

  return parseContractSpec(document, filePath);
}
