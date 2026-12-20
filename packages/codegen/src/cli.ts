/**
 * @file cli.ts
 * @description Command line interface for @stellar-hooks/codegen.
 * @package @stellar-hooks/codegen
 * @license MIT
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { loadConfig } from "./config";
import { generate } from "./generate";
import { watchConfig } from "./watch";
import type { Logger } from "./types";

export interface CliIO {
  out: Logger;
  err: Logger;
}

interface ParsedArgs {
  command: "generate" | "watch" | "help" | "version";
  config?: string;
  cwd?: string;
  dryRun: boolean;
  quiet: boolean;
}

function readVersion(): string {
  try {
    const contents = readFileSync(path.join(__dirname, "../package.json"), "utf8");
    return (JSON.parse(contents) as { version?: string }).version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

export function usage(version = readVersion()): string {
  return `@stellar-hooks/codegen v${version}

Usage:
  stellar-hooks-codegen [generate] [options]
  stellar-hooks-codegen watch [options]

Commands:
  generate            Generate hooks from the contracts in the config (default)
  watch               Generate, then regenerate when a spec or the config changes

Options:
  -c, --config <path> Config file (default: stellar-hooks.config.* in --cwd)
      --cwd <path>    Directory to resolve the config from (default: process.cwd())
      --dry-run       Report what would be written without touching the disk
  -q, --quiet         Only print errors
  -h, --help          Show this help
  -v, --version       Show the version
`;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = { command: "generate", dryRun: false, quiet: false };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    switch (arg) {
      case "-h":
      case "--help":
        parsed.command = "help";
        break;
      case "-v":
      case "--version":
        parsed.command = "version";
        break;
      case "-c":
      case "--config":
        parsed.config = argv[index + 1];
        index += 1;
        break;
      case "--cwd":
        parsed.cwd = argv[index + 1];
        index += 1;
        break;
      case "--dry-run":
        parsed.dryRun = true;
        break;
      case "-q":
      case "--quiet":
        parsed.quiet = true;
        break;
      case "generate":
      case "watch":
        parsed.command = arg;
        break;
      default:
        if (arg !== undefined && !arg.startsWith("-")) {
          throw new Error(`unknown command "${arg}". Run with --help for usage.`);
        }
        if (arg !== undefined) {
          throw new Error(`unknown option "${arg}". Run with --help for usage.`);
        }
    }
  }

  return parsed;
}

/** Runs the CLI and resolves with the process exit code. */
export async function main(argv: string[], io: Partial<CliIO> = {}): Promise<number> {
  const out = io.out ?? ((message: string) => process.stdout.write(`${message}\n`));
  const err = io.err ?? ((message: string) => process.stderr.write(`${message}\n`));

  let parsed: ParsedArgs;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    err(error instanceof Error ? error.message : String(error));
    return 1;
  }

  if (parsed.command === "help") {
    out(usage());
    return 0;
  }
  if (parsed.command === "version") {
    out(readVersion());
    return 0;
  }

  const log: Logger = parsed.quiet ? () => {} : out;

  try {
    if (parsed.command === "watch") {
      const watcher = watchConfig({
        cwd: parsed.cwd,
        configPath: parsed.config,
        log,
        onEvent: (event) => {
          if (event.type === "error") {
            err(`error: ${event.error?.message ?? "unknown error"}`);
            return;
          }
          log(`generated ${event.files.length} file(s)`);
        },
      });
      await watcher.ready;
      log("watching for changes…");
      return 0;
    }

    const config = await loadConfig({ cwd: parsed.cwd, configPath: parsed.config });
    const result = await generate(config, { dryRun: parsed.dryRun, log });

    if (parsed.dryRun) {
      for (const file of result.files) {
        log(`would write ${path.relative(process.cwd(), file.path)}`);
      }
      log(`${result.files.length} file(s) would be generated`);
      return 0;
    }

    for (const written of result.written) {
      log(`wrote ${path.relative(process.cwd(), written)}`);
    }
    log(`${result.written.length} file(s) generated`);
    return 0;
  } catch (error) {
    err(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
