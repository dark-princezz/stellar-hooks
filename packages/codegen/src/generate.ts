/**
 * @file generate.ts
 * @description Turns contract specs into typed stellar-hooks modules.
 * @package @stellar-hooks/codegen
 * @license MIT
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CodegenError } from "./errors";
import { applyPlugins } from "./plugins";
import { readContractSpec, typeToString } from "./spec";
import type {
  ContractFunction,
  ContractSpec,
  ContractStruct,
  SorobanType,
} from "./spec";
import type {
  GenerateResult,
  GeneratedFile,
  HookMode,
  Logger,
  ResolvedConfig,
  ResolvedContract,
} from "./types";

// ─── Naming ───────────────────────────────────────────────────────────────────

export function pascalCase(value: string): string {
  const parts = value.split(/[^A-Za-z0-9]+|(?<=[a-z0-9])(?=[A-Z])/).filter(Boolean);
  return parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");
}

export function camelCase(value: string): string {
  const pascal = pascalCase(value);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

// ─── Type rendering ───────────────────────────────────────────────────────────

const SCALAR_TS: Record<string, string> = {
  u32: "number",
  i32: "number",
  u64: "bigint",
  i64: "bigint",
  u128: "bigint",
  i128: "bigint",
  u256: "bigint",
  i256: "bigint",
  bool: "boolean",
  address: "string",
  string: "string",
  symbol: "string",
  bytes: "Uint8Array",
  void: "void",
  val: "unknown",
  timepoint: "bigint",
  duration: "bigint",
};

const SCALAR_SCVAL_OPTION: Record<string, string> = {
  u32: "u32",
  i32: "i32",
  u64: "u64",
  i64: "i64",
  u128: "u128",
  i128: "i128",
  u256: "u256",
  i256: "i256",
  bool: "bool",
  address: "address",
  string: "string",
  symbol: "symbol",
  bytes: "bytes",
};

interface TypeRenderer {
  /** TypeScript type for values the generated hook accepts or returns. */
  tsType(type: SorobanType): string;
  /**
   * `nativeToScVal` type option, or `null` when the value must be passed
   * through as an `xdr.ScVal`.
   */
  scValOption(type: SorobanType): string | null;
}

function createTypeRenderer(spec: ContractSpec, prefix: string): TypeRenderer {
  const structNames = new Set(spec.structs.map((struct) => struct.name));
  const structTypeName = (name: string) => `${prefix}${pascalCase(name)}`;

  const scValOption = (type: SorobanType): string | null => {
    switch (type.kind) {
      case "scalar":
        return SCALAR_SCVAL_OPTION[type.name] ?? null;
      case "bytes_n":
        return "bytes";
      case "vec":
      case "option":
        return scValOption(type.element);
      default:
        return null;
    }
  };

  const tsType = (type: SorobanType): string => {
    switch (type.kind) {
      case "scalar":
        return SCALAR_TS[type.name] ?? "unknown";
      case "bytes_n":
        return "Uint8Array";
      case "vec": {
        const element = tsType(type.element);
        return /[|&\s]/.test(element) ? `(${element})[]` : `${element}[]`;
      }
      case "option":
        return `${tsType(type.element)} | null`;
      case "map":
        return `Map<${tsType(type.key)}, ${tsType(type.value)}>`;
      case "tuple":
        return `[${type.elements.map(tsType).join(", ")}]`;
      case "result":
        return "unknown";
      case "udt":
        return structNames.has(type.name) ? structTypeName(type.name) : "unknown";
    }
  };

  return { tsType, scValOption };
}

function argType(renderer: TypeRenderer, type: SorobanType): string {
  return renderer.scValOption(type) === null ? "xdr.ScVal" : renderer.tsType(type);
}

// ─── Contract module generation ───────────────────────────────────────────────

export interface GenerateModuleOptions {
  /** Relative spec path used in the file header. */
  sourcePath?: string;
}

function selectFunctions(spec: ContractSpec, contract: ResolvedContract): ContractFunction[] {
  const available = new Set(spec.functions.map((fn) => fn.name));

  for (const name of contract.include ?? []) {
    if (!available.has(name)) {
      throw new CodegenError(
        `contract "${contract.name}": "include" lists "${name}", which is not in the spec (available: ${[...available].join(", ")})`,
      );
    }
  }
  for (const name of Object.keys(contract.functions)) {
    if (!available.has(name)) {
      throw new CodegenError(
        `contract "${contract.name}": "functions.${name}" does not match a function in the spec (available: ${[...available].join(", ")})`,
      );
    }
  }

  return spec.functions.filter((fn) => {
    if (contract.include && !contract.include.includes(fn.name)) return false;
    return !contract.exclude.includes(fn.name);
  });
}

function modeOf(contract: ResolvedContract, fn: ContractFunction): HookMode {
  return contract.functions[fn.name]?.mode ?? "read";
}

function renderStruct(renderer: TypeRenderer, prefix: string, struct: ContractStruct): string {
  const name = `${prefix}${pascalCase(struct.name)}`;
  const fields = struct.fields.map((field) => `  ${field.name}: ${renderer.tsType(field.type)};`);
  return `/** Struct \`${struct.name}\` from the contract spec. */\nexport interface ${name} {\n${fields.join("\n")}\n}`;
}

function renderArgsInterface(
  renderer: TypeRenderer,
  name: string,
  fn: ContractFunction,
): string {
  const fields = fn.inputs.map((input) => {
    const doc = input.doc ? `  /** ${input.doc} */\n` : "";
    return `${doc}  ${input.name}: ${argType(renderer, input.type)};`;
  });
  return `/** Arguments for \`${fn.name}\`. */\nexport interface ${name} {\n${fields.join("\n")}\n}`;
}

function renderConversion(renderer: TypeRenderer, fn: ContractFunction): string[] {
  return fn.inputs.map((input) => {
    const option = renderer.scValOption(input.type);
    if (option === null) return `      args.${input.name},`;
    return `      nativeToScVal(args.${input.name}, { type: "${option}" }),`;
  });
}

function renderHook(
  renderer: TypeRenderer,
  contract: ResolvedContract,
  prefix: string,
  fn: ContractFunction,
): string {
  const hookName = `use${prefix}${pascalCase(fn.name)}`;
  const argsName = `${prefix}${pascalCase(fn.name)}Args`;
  const mode = modeOf(contract, fn);
  const resultType =
    fn.outputs.length === 1
      ? renderer.tsType(fn.outputs[0] as SorobanType)
      : fn.outputs.length === 0
        ? "void"
        : "unknown";

  const contractIdExpression = contract.contractId ? "CONTRACT_ID" : "contractId";
  const params: string[] = [];
  if (!contract.contractId) params.push("contractId: string");
  if (fn.inputs.length > 0) params.push(`args: ${argsName}`);
  params.push(
    mode === "read"
      ? `options: UseSorobanReadOptions<${resultType}> = {}`
      : `options: Partial<Omit<ContractCallOptions<${resultType}>, "contractId">> = {}`,
  );

  const callArgs = renderConversion(renderer, fn);
  const argsExpression =
    callArgs.length === 0 ? "[]" : `[\n${callArgs.join("\n")}\n    ]`;

  const body =
    mode === "read"
      ? `  return useSorobanRead<${resultType}>(\n    ${contractIdExpression},\n    "${fn.name}",\n    ${argsExpression},\n    options,\n  );`
      : `  return useSorobanContract<${resultType}>(${contractIdExpression}, {\n    ...options,\n    method: "${fn.name}",\n    args: ${argsExpression},\n  });`;

  const returnType =
    mode === "read"
      ? `UseSorobanReadReturn<${resultType}>`
      : `UseContractCallReturn<${resultType}>`;

  const doc = fn.doc
    ? `/** ${fn.doc} */`
    : `/** ${mode === "read" ? "Simulates" : "Invokes"} \`${fn.name}\` on the \`${contract.name}\` contract. */`;

  return `${doc}\nexport function ${hookName}(\n  ${params.join(",\n  ")},\n): ${returnType} {\n${body}\n}`;
}

function renderMetadata(
  contract: ResolvedContract,
  prefix: string,
  functions: ContractFunction[],
): string {
  const entries = functions.map((fn) => {
    const inputs = fn.inputs
      .map((input) => `{ name: "${input.name}", type: "${typeToString(input.type)}" }`)
      .join(", ");
    const outputs = fn.outputs.map((output) => `"${typeToString(output)}"`).join(", ");
    return `    ${fn.name}: { mode: "${modeOf(contract, fn)}", inputs: [${inputs}], outputs: [${outputs}] },`;
  });

  return `/** Metadata for the \`${contract.name}\` contract, as read from its spec. */\nexport const ${camelCase(contract.name)}Contract = {\n  name: "${contract.name}",\n  contractId: ${contract.contractId ? `"${contract.contractId}"` : "null"},\n  functions: {\n${entries.join("\n")}\n  },\n} as const;`;
}

/** Renders the TypeScript module for one contract. */
export function generateContractModule(
  spec: ContractSpec,
  contract: ResolvedContract,
  options: GenerateModuleOptions = {},
): string {
  const prefix = pascalCase(contract.name);
  const renderer = createTypeRenderer(spec, prefix);
  const functions = selectFunctions(spec, contract);

  const usesRead = functions.some((fn) => modeOf(contract, fn) === "read");
  const usesWrite = functions.some((fn) => modeOf(contract, fn) === "write");
  const usesNativeToScVal = functions.some((fn) =>
    fn.inputs.some((input) => renderer.scValOption(input.type) !== null),
  );
  const usesXdr = functions.some((fn) =>
    fn.inputs.some((input) => renderer.scValOption(input.type) === null),
  );

  const header = [
    "// Generated by @stellar-hooks/codegen. Do not edit.",
    options.sourcePath ? `// Source: ${options.sourcePath}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const sdkImports = [usesNativeToScVal ? "nativeToScVal" : null, usesXdr ? "xdr" : null].filter(
    Boolean,
  ) as string[];

  const valueImports = [usesRead ? "useSorobanRead" : null, usesWrite ? "useSorobanContract" : null]
    .filter(Boolean)
    .sort() as string[];

  const typeImports = [
    usesWrite ? "ContractCallOptions" : null,
    usesWrite ? "UseContractCallReturn" : null,
    usesRead ? "UseSorobanReadOptions" : null,
    usesRead ? "UseSorobanReadReturn" : null,
  ].filter(Boolean) as string[];

  const blocks: string[] = [header, ""];

  if (sdkImports.length > 0) {
    blocks.push(`import { ${sdkImports.sort().join(", ")} } from "@stellar/stellar-sdk";`);
  }
  if (valueImports.length > 0) {
    blocks.push(`import { ${valueImports.join(", ")} } from "stellar-hooks";`);
  }
  if (typeImports.length > 0) {
    blocks.push(`import type { ${typeImports.sort().join(", ")} } from "stellar-hooks";`);
  }

  if (contract.contractId) {
    blocks.push("", `const CONTRACT_ID = "${contract.contractId}" as const;`);
  }

  blocks.push("", renderMetadata(contract, prefix, functions));

  for (const struct of spec.structs) {
    blocks.push("", renderStruct(renderer, prefix, struct));
  }

  for (const fn of functions) {
    if (fn.inputs.length > 0) {
      blocks.push("", renderArgsInterface(renderer, `${prefix}${pascalCase(fn.name)}Args`, fn));
    }
    blocks.push("", renderHook(renderer, contract, prefix, fn));
  }

  return `${blocks.join("\n")}\n`;
}

// ─── Whole-project generation ─────────────────────────────────────────────────

function renderBarrel(files: GeneratedFile[]): string {
  const exports = files
    .map((file) => file.relativePath.replace(/\\/g, "/"))
    .filter((relativePath) => !relativePath.startsWith("../"))
    .map((relativePath) => relativePath.replace(/\.ts$/, ""))
    .map((relativePath) => (relativePath.startsWith(".") ? relativePath : `./${relativePath}`))
    .sort()
    .map((specifier) => `export * from "${specifier}";`);

  return [
    "// Generated by @stellar-hooks/codegen. Do not edit.",
    ...exports,
    "",
  ].join("\n");
}

/** Generates every module for a resolved config, without touching the disk. */
export function generateFiles(config: ResolvedConfig): GeneratedFile[] {
  const files: GeneratedFile[] = config.contracts.map((contract) => {
    const spec = readContractSpec(contract.specPath);
    const contents = generateContractModule(spec, contract, {
      sourcePath: path.relative(config.rootDir, contract.specPath).split(path.sep).join("/"),
    });

    return {
      path: contract.outputPath,
      relativePath: path.relative(config.outDir, contract.outputPath).split(path.sep).join("/"),
      contents,
      contract: contract.name,
    };
  });

  const barrelPath = path.join(config.outDir, "index.ts");
  if (!files.some((file) => file.path === barrelPath)) {
    files.push({
      path: barrelPath,
      relativePath: "index.ts",
      contents: renderBarrel(files),
      contract: null,
    });
  }

  return files;
}

export interface GenerateOptions {
  /** Compute the output without writing anything. */
  dryRun?: boolean;
  log?: Logger;
}

/**
 * Generates every module, runs the configured output plugins, and writes the
 * result to disk.
 */
export async function generate(
  config: ResolvedConfig,
  options: GenerateOptions = {},
): Promise<GenerateResult> {
  const files = generateFiles(config);
  const output = await applyPlugins(files, config, {
    dryRun: options.dryRun,
    log: options.log,
  });

  const written: string[] = [];

  if (!options.dryRun) {
    for (const file of output) {
      mkdirSync(path.dirname(file.path), { recursive: true });
      writeFileSync(file.path, file.contents, "utf8");
      written.push(file.path);
    }
  }

  return { files: output, written };
}
