/**
 * @file plugins.ts
 * @description Output plugin pipeline for generated files.
 * @package @stellar-hooks/codegen
 * @license MIT
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CodegenError } from "./errors";
import type { GeneratedFile, Logger, PluginContext, ResolvedConfig } from "./types";

export interface ApplyPluginsOptions {
  dryRun?: boolean;
  log?: Logger;
}

function isInside(directory: string, candidate: string): boolean {
  return candidate === directory || candidate.startsWith(`${directory}${path.sep}`);
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Runs `transform` for every file through each plugin in order, then calls
 * `afterGenerate` once per plugin.
 *
 * A plugin can return `null` from `transform` to drop a file, or return a
 * modified copy. Anything else keeps the file as-is.
 */
export async function applyPlugins(
  files: GeneratedFile[],
  config: ResolvedConfig,
  options: ApplyPluginsOptions = {},
): Promise<GeneratedFile[]> {
  const log = options.log ?? (() => {});
  const extraFiles: string[] = [];

  const context: PluginContext = {
    config,
    outDir: config.outDir,
    files,
    log,
    async writeFile(relativePath: string, contents: string): Promise<string> {
      const absolutePath = path.resolve(config.outDir, relativePath);
      if (!isInside(config.outDir, absolutePath)) {
        throw new CodegenError(
          `plugin tried to write outside the output directory: "${relativePath}"`,
        );
      }
      if (!options.dryRun) {
        mkdirSync(path.dirname(absolutePath), { recursive: true });
        writeFileSync(absolutePath, contents, "utf8");
      }
      extraFiles.push(absolutePath);
      return absolutePath;
    },
  };

  let current = files;

  for (const plugin of config.plugins) {
    if (!plugin.transform) continue;

    const next: GeneratedFile[] = [];
    for (const file of current) {
      let result: GeneratedFile | null;
      try {
        result = await plugin.transform(file, context);
      } catch (error) {
        throw new CodegenError(
          `plugin "${plugin.name}" failed on ${file.relativePath}: ${describe(error)}`,
        );
      }

      if (result === null) {
        log(`plugin "${plugin.name}" skipped ${file.relativePath}`);
        continue;
      }
      if (typeof result.contents !== "string" || typeof result.path !== "string") {
        throw new CodegenError(
          `plugin "${plugin.name}" returned an invalid file for ${file.relativePath}`,
        );
      }
      next.push(result);
    }
    current = next;
  }

  for (const plugin of config.plugins) {
    if (!plugin.afterGenerate) continue;
    try {
      await plugin.afterGenerate(context);
    } catch (error) {
      throw new CodegenError(`plugin "${plugin.name}" failed in afterGenerate: ${describe(error)}`);
    }
  }

  if (extraFiles.length > 0) {
    log(`plugins wrote ${extraFiles.length} extra file(s)`);
  }

  return current;
}
