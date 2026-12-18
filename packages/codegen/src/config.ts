/**
 * @file config.ts
 * @description Loading and validation of `stellar-hooks.config.*` files.
 * @package @stellar-hooks/codegen
 * @license MIT
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { ConfigError } from "./errors";
import type {
  CodegenPlugin,
  ContractConfig,
  FunctionConfig,
  HookMode,
  ResolvedConfig,
  ResolvedContract,
  StellarHooksConfig,
} from "./types";

/** Config file names searched for, in order of precedence. */
export const CONFIG_FILE_NAMES = [
  "stellar-hooks.config.ts",
  "stellar-hooks.config.mts",
  "stellar-hooks.config.js",
  "stellar-hooks.config.mjs",
  "stellar-hooks.config.cjs",
  "stellar-hooks.config.json",
] as const;

export const DEFAULT_OUT_DIR = "src/generated";

const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const CONTRACT_ID_PATTERN = /^C[A-Z2-7]{55}$/;
const HOOK_MODES: HookMode[] = ["read", "write"];

/** Identity helper that gives editor completions inside config files. */
export function defineConfig(config: StellarHooksConfig): StellarHooksConfig {
  return config;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Finds the closest config file in `cwd`, or `null` when there is none. */
export function findConfigFile(cwd: string = process.cwd()): string | null {
  for (const name of CONFIG_FILE_NAMES) {
    const candidate = path.join(cwd, name);
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

/**
 * Loads a config module. `require` is used rather than `import()` so the
 * CommonJS build works without a loader, and so the module cache can be
 * invalidated when the config changes in watch mode.
 */
const requireConfig = createRequire(
  typeof __filename === "string" ? __filename : path.join(process.cwd(), "stellar-hooks-codegen.cjs"),
);

function readConfigFile(configPath: string): unknown {
  const extension = path.extname(configPath).toLowerCase();

  if (extension === ".json") {
    let contents: string;
    try {
      contents = readFileSync(configPath, "utf8");
    } catch (error) {
      throw new ConfigError(describe(error), configPath);
    }
    try {
      return JSON.parse(contents);
    } catch (error) {
      throw new ConfigError(`invalid JSON: ${describe(error)}`, configPath);
    }
  }

  if (![".ts", ".mts", ".js", ".mjs", ".cjs"].includes(extension)) {
    throw new ConfigError(
      `unsupported config extension "${extension}"; use .ts, .mts, .js, .mjs, .cjs or .json`,
      configPath,
    );
  }

  try {
    const resolved = requireConfig.resolve(configPath);
    delete requireConfig.cache[resolved];
    const loaded = requireConfig(resolved) as Record<string, unknown> | undefined;
    return loaded?.default ?? loaded?.config ?? loaded;
  } catch (error) {
    const message = describe(error);
    const code = (error as { code?: string }).code;

    if (code === "ERR_REQUIRE_ESM") {
      throw new ConfigError(
        `this Node.js version cannot require an ES module config. Use a .cjs or .json config, or Node.js 22.12+ which supports require(esm).`,
        configPath,
      );
    }
    if (extension === ".ts" || extension === ".mts") {
      throw new ConfigError(
        `this Node.js version cannot run TypeScript config files (${message}). Use a .cjs or .json config, or Node.js 22.6+ with --experimental-strip-types.`,
        configPath,
      );
    }
    throw new ConfigError(`could not load config: ${message}`, configPath);
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readStringArray(value: unknown, field: string, configPath: string): string[] {
  if (!Array.isArray(value)) {
    throw new ConfigError(`"${field}" must be an array of strings`, configPath);
  }
  return value.map((item, index) => {
    if (typeof item !== "string" || item.trim().length === 0) {
      throw new ConfigError(`"${field}[${index}]" must be a non-empty string`, configPath);
    }
    return item;
  });
}

function readFunctions(value: unknown, configPath: string, contractName: string): Record<string, FunctionConfig> {
  if (value === undefined) return {};
  if (!isRecord(value)) {
    throw new ConfigError(`contract "${contractName}": "functions" must be an object`, configPath);
  }

  const functions: Record<string, FunctionConfig> = {};

  for (const [name, settings] of Object.entries(value)) {
    if (!isRecord(settings)) {
      throw new ConfigError(
        `contract "${contractName}": "functions.${name}" must be an object`,
        configPath,
      );
    }
    const mode = settings.mode;
    if (mode === undefined) {
      functions[name] = {};
      continue;
    }
    if (typeof mode !== "string" || !HOOK_MODES.includes(mode as HookMode)) {
      throw new ConfigError(
        `contract "${contractName}": "functions.${name}.mode" must be "read" or "write"`,
        configPath,
      );
    }
    functions[name] = { mode: mode as HookMode };
  }

  return functions;
}

function readContract(value: unknown, index: number, configPath: string, rootDir: string, outDir: string): ResolvedContract {
  if (!isRecord(value)) {
    throw new ConfigError(`"contracts[${index}]" must be an object`, configPath);
  }

  const name = value.name;
  if (typeof name !== "string" || name.trim().length === 0) {
    throw new ConfigError(`"contracts[${index}].name" must be a non-empty string`, configPath);
  }
  if (!NAME_PATTERN.test(name)) {
    throw new ConfigError(
      `"contracts[${index}].name" ("${name}") must start with a letter or underscore and contain only letters, digits, "_" or "-"`,
      configPath,
    );
  }

  const spec = value.spec;
  if (typeof spec !== "string" || spec.trim().length === 0) {
    throw new ConfigError(`contract "${name}": "spec" must be a non-empty path`, configPath);
  }

  const contractId = value.contractId;
  if (contractId !== undefined) {
    if (typeof contractId !== "string" || !CONTRACT_ID_PATTERN.test(contractId)) {
      throw new ConfigError(
        `contract "${name}": "contractId" must be a 56-character contract address starting with "C"`,
        configPath,
      );
    }
  }

  const output = value.output;
  if (output !== undefined && (typeof output !== "string" || output.trim().length === 0)) {
    throw new ConfigError(`contract "${name}": "output" must be a non-empty path`, configPath);
  }

  const include = value.include === undefined ? null : readStringArray(value.include, `contracts[${index}].include`, configPath);
  const exclude = value.exclude === undefined ? [] : readStringArray(value.exclude, `contracts[${index}].exclude`, configPath);

  const overlap = include?.filter((name) => exclude.includes(name)) ?? [];
  if (overlap.length > 0) {
    throw new ConfigError(
      `contract "${name}": ${overlap.join(", ")} listed in both "include" and "exclude"`,
      configPath,
    );
  }

  return {
    name,
    specPath: path.resolve(rootDir, spec),
    outputPath: output ? path.resolve(rootDir, output) : path.join(outDir, `${name}.ts`),
    contractId: contractId ?? null,
    include,
    exclude,
    functions: readFunctions(value.functions, configPath, name),
  };
}

function readPlugins(value: unknown, configPath: string): CodegenPlugin[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new ConfigError(`"plugins" must be an array`, configPath);
  }

  const seen = new Set<string>();

  return value.map((plugin, index) => {
    if (!isRecord(plugin)) {
      throw new ConfigError(`"plugins[${index}]" must be an object`, configPath);
    }
    const name = plugin.name;
    if (typeof name !== "string" || name.trim().length === 0) {
      throw new ConfigError(`"plugins[${index}].name" must be a non-empty string`, configPath);
    }
    if (seen.has(name)) {
      throw new ConfigError(`duplicate plugin name "${name}"`, configPath);
    }
    seen.add(name);

    const transform = plugin.transform;
    const afterGenerate = plugin.afterGenerate;
    if (transform !== undefined && typeof transform !== "function") {
      throw new ConfigError(`plugin "${name}": "transform" must be a function`, configPath);
    }
    if (afterGenerate !== undefined && typeof afterGenerate !== "function") {
      throw new ConfigError(`plugin "${name}": "afterGenerate" must be a function`, configPath);
    }

    return plugin as unknown as CodegenPlugin;
  });
}

function validateConfig(raw: unknown, configPath: string): StellarHooksConfig {
  if (!isRecord(raw)) {
    throw new ConfigError(`config must export an object`, configPath);
  }

  const contracts = raw.contracts;
  if (!Array.isArray(contracts) || contracts.length === 0) {
    throw new ConfigError(`"contracts" must be a non-empty array`, configPath);
  }

  const outDir = raw.outDir;
  if (outDir !== undefined && (typeof outDir !== "string" || outDir.trim().length === 0)) {
    throw new ConfigError(`"outDir" must be a non-empty string`, configPath);
  }

  return {
    outDir: outDir as string | undefined,
    contracts: contracts as ContractConfig[],
    plugins: raw.plugins as CodegenPlugin[] | undefined,
  };
}

/** Loads, validates and resolves a config file into absolute paths. */
export async function loadConfig(
  options: { cwd?: string; configPath?: string } = {},
): Promise<ResolvedConfig> {
  const cwd = options.cwd ?? process.cwd();
  const configPath = options.configPath ? path.resolve(cwd, options.configPath) : findConfigFile(cwd);

  if (!configPath) {
    throw new ConfigError(
      `no config file found in ${cwd}. Create one of: ${CONFIG_FILE_NAMES.join(", ")}`,
    );
  }
  if (!existsSync(configPath)) {
    throw new ConfigError(`config file does not exist`, configPath);
  }

  const raw = readConfigFile(configPath);
  const config = validateConfig(raw, configPath);

  const rootDir = path.dirname(configPath);
  const outDir = path.resolve(rootDir, config.outDir ?? DEFAULT_OUT_DIR);

  const names = new Set<string>();
  const contracts = config.contracts.map((contract, index) => {
    const resolved = readContract(contract, index, configPath, rootDir, outDir);
    if (names.has(resolved.name)) {
      throw new ConfigError(`duplicate contract name "${resolved.name}"`, configPath);
    }
    names.add(resolved.name);
    return resolved;
  });

  const outputPaths = new Set<string>();
  for (const contract of contracts) {
    if (outputPaths.has(contract.outputPath)) {
      throw new ConfigError(
        `contract "${contract.name}" writes to ${contract.outputPath}, which another contract also uses`,
        configPath,
      );
    }
    outputPaths.add(contract.outputPath);
  }

  return {
    rootDir,
    configPath,
    outDir,
    contracts,
    plugins: readPlugins(config.plugins, configPath),
  };
}
