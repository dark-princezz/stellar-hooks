/**
 * @file wasm.ts
 * @description Extracts and decodes the `contractspecv0` custom section from a Soroban WASM file.
 * @package @stellar-hooks/codegen
 * @license MIT
 */

import { createRequire } from "node:module";
import { SpecError } from "./errors";

const WASM_MAGIC = [0x00, 0x61, 0x73, 0x6d];
const SPEC_SECTION_NAME = "contractspecv0";

const requireModule = createRequire(__filename);

/**
 * Structural view of the XDR values returned by `@stellar/stellar-sdk`.
 * The SDK is an optional peer, so its types are not imported here.
 */
interface XdrNode {
  switch(): { name: string };
  toXDR(): Uint8Array;
}

interface NamedNode {
  name(): unknown;
}

interface DocNode {
  doc(): unknown;
}

interface TypeDefNode extends XdrNode {
  udt(): NamedNode;
  option(): TypeDefNode;
  vec(): TypeDefNode;
  map(): { keyType(): TypeDefNode; valueType(): TypeDefNode };
  tuple(): { value(): TypeDefNode[] };
  result(): { okType(): TypeDefNode; errType(): TypeDefNode };
  bytesN(): number;
}

interface InputNode extends NamedNode, DocNode {
  type(): TypeDefNode;
}

interface FunctionNode extends NamedNode, DocNode {
  inputs(): InputNode[];
  outputs(): TypeDefNode[];
}

interface FieldNode extends NamedNode {
  type(): TypeDefNode;
}

interface StructNode extends NamedNode {
  fields(): FieldNode[];
}

interface UnionCaseNode extends XdrNode {
  voidCase(): NamedNode;
  tupleCase(): NamedNode;
}

interface UnionNode extends NamedNode {
  cases(): UnionCaseNode[];
}

interface EnumNode extends NamedNode {
  cases(): NamedNode[];
}

interface SpecEntryNode extends XdrNode {
  functionV0(): FunctionNode;
  udtStructV0(): StructNode;
  udtUnionV0(): UnionNode;
  udtEnumV0(): EnumNode;
  udtErrorEnumV0(): EnumNode;
}

interface SpecEntryStatic {
  fromXDR(input: Buffer): SpecEntryNode;
}

function isWasm(bytes: Uint8Array): boolean {
  return WASM_MAGIC.every((byte, index) => bytes[index] === byte);
}

/** Reads an unsigned LEB128 integer at `offset`. */
function readUnsignedLeb128(bytes: Uint8Array, offset: number): { value: number; next: number } {
  let result = 0;
  let shift = 0;
  let index = offset;

  for (;;) {
    if (index >= bytes.length) {
      throw new SpecError("unexpected end of WASM while reading a LEB128 integer");
    }
    const byte = bytes[index] as number;
    index += 1;
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
    if (shift > 35) {
      throw new SpecError("LEB128 integer is too large in WASM");
    }
  }

  return { value: result >>> 0, next: index };
}

/**
 * Returns the payload of the `contractspecv0` custom section, or `null` when the
 * module does not carry a contract spec.
 */
export function extractContractSpecSection(bytes: Uint8Array): Uint8Array | null {
  if (!isWasm(bytes)) {
    throw new SpecError("not a WebAssembly module (missing \\0asm magic bytes)");
  }

  let offset = 8; // magic (4 bytes) + version (4 bytes)

  while (offset < bytes.length) {
    const sectionId = bytes[offset] as number;
    const size = readUnsignedLeb128(bytes, offset + 1);
    const payloadStart = size.next;
    const payloadEnd = payloadStart + size.value;

    if (payloadEnd > bytes.length) {
      throw new SpecError("truncated WASM section");
    }

    if (sectionId === 0) {
      const nameLength = readUnsignedLeb128(bytes, payloadStart);
      const nameEnd = nameLength.next + nameLength.value;
      const name = Buffer.from(bytes.subarray(nameLength.next, nameEnd)).toString("utf8");
      if (name === SPEC_SECTION_NAME) {
        return bytes.subarray(nameEnd, payloadEnd);
      }
    }

    offset = payloadEnd;
  }

  return null;
}

function loadXdr(): { ScSpecEntry: SpecEntryStatic } {
  try {
    const sdk = requireModule("@stellar/stellar-sdk") as {
      xdr?: { ScSpecEntry?: unknown };
    };
    const entry = sdk.xdr?.ScSpecEntry;
    if (entry) return { ScSpecEntry: entry as SpecEntryStatic };
  } catch {
    // Fall through to the actionable error below.
  }

  throw new SpecError(
    "reading a .wasm spec requires @stellar/stellar-sdk. Install it, or export the spec to JSON with `stellar contract info interface --output json`.",
  );
}

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Buffer.isBuffer(value)) return value.toString("utf8");
  if (value === undefined || value === null) return "";
  return String(value);
}

const PRIMITIVE_TYPES: Record<string, string> = {
  scSpecTypeU32: "u32",
  scSpecTypeI32: "i32",
  scSpecTypeU64: "u64",
  scSpecTypeI64: "i64",
  scSpecTypeU128: "u128",
  scSpecTypeI128: "i128",
  scSpecTypeU256: "u256",
  scSpecTypeI256: "i256",
  scSpecTypeBool: "bool",
  scSpecTypeAddress: "address",
  scSpecTypeString: "string",
  scSpecTypeSymbol: "symbol",
  scSpecTypeBytes: "bytes",
  scSpecTypeVoid: "void",
  scSpecTypeVal: "val",
  scSpecTypeTimepoint: "timepoint",
  scSpecTypeDuration: "duration",
};

function typeDefToString(typeDef: TypeDefNode): string {
  const name = typeDef.switch().name;

  const primitive = PRIMITIVE_TYPES[name];
  if (primitive) return primitive;

  switch (name) {
    case "scSpecTypeBytesN":
      return `bytes_n<${typeDef.bytesN()}>`;
    case "scSpecTypeOption":
      return `option<${typeDefToString(typeDef.option())}>`;
    case "scSpecTypeVec":
      return `vec<${typeDefToString(typeDef.vec())}>`;
    case "scSpecTypeMap": {
      const map = typeDef.map();
      return `map<${typeDefToString(map.keyType())},${typeDefToString(map.valueType())}>`;
    }
    case "scSpecTypeTuple":
      return `tuple<${typeDef.tuple().value().map(typeDefToString).join(",")}>`;
    case "scSpecTypeResult": {
      const result = typeDef.result();
      return `result<${typeDefToString(result.okType())},${typeDefToString(result.errType())}>`;
    }
    case "scSpecTypeUdt":
      return `udt<${asText(typeDef.udt().name())}>`;
    default:
      return name.replace(/^scSpecType/, "").toLowerCase();
  }
}

function unionCaseNames(cases: UnionCaseNode[]): Array<{ name: string }> {
  return cases.map((unionCase) => {
    const kind = unionCase.switch().name;
    const body = kind === "scSpecUdtUnionCaseVoidV0" ? unionCase.voidCase() : unionCase.tupleCase();
    return { name: asText(body.name()) };
  });
}

function entryToDocument(entry: SpecEntryNode): Record<string, unknown> {
  switch (entry.switch().name) {
    case "scSpecEntryFunctionV0": {
      const fn = entry.functionV0();
      return {
        type: "function",
        name: asText(fn.name()),
        doc: asText(fn.doc()),
        inputs: fn.inputs().map((input) => ({
          name: asText(input.name()),
          type: typeDefToString(input.type()),
          doc: asText(input.doc()),
        })),
        outputs: fn.outputs().map(typeDefToString),
      };
    }
    case "scSpecEntryUdtStructV0": {
      const udt = entry.udtStructV0();
      return {
        type: "udt",
        name: asText(udt.name()),
        struct: {
          fields: udt.fields().map((field) => ({
            name: asText(field.name()),
            type: typeDefToString(field.type()),
          })),
        },
      };
    }
    case "scSpecEntryUdtUnionV0": {
      const udt = entry.udtUnionV0();
      return { type: "udt", name: asText(udt.name()), union: { cases: unionCaseNames(udt.cases()) } };
    }
    case "scSpecEntryUdtEnumV0": {
      const udt = entry.udtEnumV0();
      return {
        type: "udt",
        name: asText(udt.name()),
        enum: { cases: udt.cases().map((item) => ({ name: asText(item.name()) })) },
      };
    }
    case "scSpecEntryUdtErrorEnumV0": {
      const udt = entry.udtErrorEnumV0();
      return {
        type: "udt",
        name: asText(udt.name()),
        errorEnum: { cases: udt.cases().map((item) => ({ name: asText(item.name()) })) },
      };
    }
    default:
      return { type: "unknown", name: entry.switch().name };
  }
}

/** Decodes every entry of a contract spec section into the JSON entry form. */
export function specEntriesFromWasm(bytes: Uint8Array): unknown[] {
  const payload = extractContractSpecSection(bytes);
  if (!payload) {
    throw new SpecError(
      "WASM module has no contractspecv0 section; build the contract with `stellar contract build` or export a JSON spec instead",
    );
  }

  const { ScSpecEntry } = loadXdr();
  const documents: unknown[] = [];
  let offset = 0;

  while (offset < payload.length) {
    const decoded = readEntry(payload, offset, ScSpecEntry);
    documents.push(entryToDocument(decoded.entry));
    offset += decoded.size;
  }

  return documents;
}

function readEntry(
  payload: Uint8Array,
  offset: number,
  ScSpecEntry: SpecEntryStatic,
): { entry: SpecEntryNode; size: number } {
  let low = 1;
  let high = payload.length - offset;

  while (low <= high) {
    const size = Math.floor((low + high) / 2);
    const slice = Buffer.from(payload.subarray(offset, offset + size));

    try {
      const entry = ScSpecEntry.fromXDR(slice);
      const encoded = Buffer.from(entry.toXDR());
      if (encoded.length === size) {
        return { entry, size };
      }
      high = size - 1;
      continue;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("not entirely consumed")) {
        high = size - 1;
      } else {
        low = size + 1;
      }
    }
  }

  throw new SpecError(`could not decode a contract spec entry at byte ${offset}`);
}
