/**
 * @file types.ts
 * @description Public types for @stellar-hooks/codegen.
 * @package @stellar-hooks/codegen
 * @license MIT
 */

/** How a generated hook invokes a contract function. */
export type HookMode = "read" | "write";

/** Per-function overrides inside a contract entry. */
export interface FunctionConfig {
  /**
   * `read` simulates the call through `useSorobanRead` and never signs.
   * `write` submits a transaction through `useSorobanContract`.
   * Default: `read`.
   */
  mode?: HookMode;
}

/** One contract to generate hooks for. */
export interface ContractConfig {
  /** Identifier used for file names, type names and hook names. */
  name: string;
  /** Path to the contract spec: a JSON spec export or a compiled `.wasm`. */
  spec: string;
  /** Output file, relative to the config file. Default: `<outDir>/<name>.ts`. */
  output?: string;
  /** Contract address baked into the generated hooks. Omit to take it as an argument. */
  contractId?: string;
  /** Only generate hooks for these functions. */
  include?: string[];
  /** Skip these functions. */
  exclude?: string[];
  /** Per-function settings, keyed by contract function name. */
  functions?: Record<string, FunctionConfig>;
}

/** Shape of a `stellar-hooks.config.*` file. */
export interface StellarHooksConfig {
  /** Directory for generated files, relative to the config file. Default: `src/generated`. */
  outDir?: string;
  contracts: ContractConfig[];
  plugins?: CodegenPlugin[];
}

/** A contract config with all paths resolved against the config file directory. */
export interface ResolvedContract {
  name: string;
  /** Absolute path to the contract spec. */
  specPath: string;
  /** Absolute path of the generated module. */
  outputPath: string;
  contractId: string | null;
  include: string[] | null;
  exclude: string[];
  functions: Record<string, FunctionConfig>;
}

/** A validated config with absolute paths. */
export interface ResolvedConfig {
  /** Directory containing the config file. */
  rootDir: string;
  /** Absolute path to the config file. */
  configPath: string;
  /** Absolute output directory. */
  outDir: string;
  contracts: ResolvedContract[];
  plugins: CodegenPlugin[];
}

/** A file produced by the generator. */
export interface GeneratedFile {
  /** Absolute path the file is written to. */
  path: string;
  /** Path relative to the output directory, with forward slashes. */
  relativePath: string;
  /** TypeScript source. */
  contents: string;
  /** Name of the contract that produced the file, or `null` for shared files. */
  contract: string | null;
}

/** Context handed to plugins while they run. */
export interface PluginContext {
  readonly config: ResolvedConfig;
  readonly outDir: string;
  /** Files generated for this run, before the plugin is applied. */
  readonly files: readonly GeneratedFile[];
  /** Writes an extra file inside the output directory. Returns the absolute path. */
  writeFile(relativePath: string, contents: string): Promise<string>;
  log(message: string): void;
}

/**
 * Customizes generated output.
 *
 * Plugins run in the order they appear in the config. Each `transform` may
 * return a modified file, or `null` to skip writing it.
 */
export interface CodegenPlugin {
  /** Unique, human-readable plugin name used in logs and error messages. */
  name: string;
  transform?(
    file: GeneratedFile,
    context: PluginContext,
  ): GeneratedFile | null | Promise<GeneratedFile | null>;
  /** Runs after every file has been written. Use it to emit extra files. */
  afterGenerate?(context: PluginContext): void | Promise<void>;
}

/** Sink for generator output. */
export type Logger = (message: string) => void;

/** Result of a generation run. */
export interface GenerateResult {
  /** Files produced for this run. */
  files: GeneratedFile[];
  /** Absolute paths written to disk. Empty for a dry run. */
  written: string[];
}
