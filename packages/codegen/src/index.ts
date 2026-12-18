/**
 * @file index.ts
 * @description Public API for @stellar-hooks/codegen.
 * @package @stellar-hooks/codegen
 * @license MIT
 */

export {
  CONFIG_FILE_NAMES,
  DEFAULT_OUT_DIR,
  defineConfig,
  findConfigFile,
  loadConfig,
} from "./config";

export { CodegenError, ConfigError, SpecError } from "./errors";

export {
  camelCase,
  generate,
  generateContractModule,
  generateFiles,
  pascalCase,
} from "./generate";
export type { GenerateModuleOptions, GenerateOptions } from "./generate";

export { applyPlugins } from "./plugins";
export type { ApplyPluginsOptions } from "./plugins";

export {
  SCALAR_TYPES,
  parseContractSpec,
  parseType,
  readContractSpec,
  typeToString,
} from "./spec";
export type {
  ContractFunction,
  ContractFunctionInput,
  ContractSpec,
  ContractStruct,
  ContractStructField,
  ContractUdt,
  ScalarType,
  SorobanType,
} from "./spec";

export { extractContractSpecSection, specEntriesFromWasm } from "./wasm";

export { watchConfig } from "./watch";
export type { WatchEvent, WatchOptions, Watcher } from "./watch";

export type {
  CodegenPlugin,
  ContractConfig,
  FunctionConfig,
  GenerateResult,
  GeneratedFile,
  HookMode,
  Logger,
  PluginContext,
  ResolvedConfig,
  ResolvedContract,
  StellarHooksConfig,
} from "./types";
