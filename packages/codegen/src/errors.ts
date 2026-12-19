/**
 * @file errors.ts
 * @description Error types thrown by the codegen tooling.
 * @package @stellar-hooks/codegen
 * @license MIT
 */

export class CodegenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CodegenError";
  }
}

/** Raised when a config file is missing, unreadable, or fails validation. */
export class ConfigError extends CodegenError {
  readonly configPath: string | null;

  constructor(message: string, configPath: string | null = null) {
    super(configPath ? `${configPath}: ${message}` : message);
    this.name = "ConfigError";
    this.configPath = configPath;
  }
}

/** Raised when a contract spec file cannot be read or understood. */
export class SpecError extends CodegenError {
  readonly specPath: string | null;

  constructor(message: string, specPath: string | null = null) {
    super(specPath ? `${specPath}: ${message}` : message);
    this.name = "SpecError";
    this.specPath = specPath;
  }
}
