/**
 * @file watch.ts
 * @description Regenerates hooks when a contract spec or the config file changes.
 * @package @stellar-hooks/codegen
 * @license MIT
 */

import { watch, type FSWatcher } from "node:fs";
import path from "node:path";
import { loadConfig } from "./config";
import { generate } from "./generate";
import type { Logger, ResolvedConfig } from "./types";

/** Emitted after every regeneration attempt. */
export interface WatchEvent {
  type: "generated" | "error";
  /** Absolute paths written by this run. */
  files: string[];
  error?: Error;
}

export interface WatchOptions {
  cwd?: string;
  configPath?: string;
  /** Coalescing window for file system events. Default: 100ms. */
  debounceMs?: number;
  log?: Logger;
  onEvent?: (event: WatchEvent) => void;
}

export interface Watcher {
  /** Stops watching and clears any pending regeneration. */
  close(): void;
  /** Resolves once the initial generation has finished. */
  ready: Promise<void>;
}

/**
 * Generates once, then regenerates whenever the config file or any referenced
 * contract spec changes. Reloads the config on every run, so new contracts are
 * picked up without a restart.
 */
export function watchConfig(options: WatchOptions = {}): Watcher {
  const debounceMs = options.debounceMs ?? 100;
  const log = options.log ?? (() => {});

  let closed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let watchers: FSWatcher[] = [];
  let running = false;
  let pending = false;
  let config: ResolvedConfig | null = null;

  const closeWatchers = () => {
    for (const watcher of watchers) watcher.close();
    watchers = [];
  };

  const arm = (current: ResolvedConfig) => {
    closeWatchers();
    if (closed) return;

    const targets = new Set<string>([
      current.configPath,
      ...current.contracts.map((contract) => contract.specPath),
    ]);

    for (const target of targets) {
      const directory = path.dirname(target);
      const basename = path.basename(target);

      try {
        const watcher = watch(directory, { persistent: true }, (_event, filename) => {
          if (filename && filename.toString() !== basename) return;
          schedule();
        });
        watcher.on("error", () => {
          // A deleted or replaced directory should not crash the watcher.
        });
        watchers.push(watcher);
      } catch {
        // The spec directory may not exist yet; the next run re-arms watchers.
      }
    }
  };

  const schedule = () => {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void runOnce();
    }, debounceMs);
  };

  const runOnce = async (): Promise<void> => {
    if (closed) return;
    if (running) {
      pending = true;
      return;
    }

    running = true;
    try {
      const loaded = await loadConfig({ cwd: options.cwd, configPath: options.configPath });
      config = loaded;
      const result = await generate(loaded, { log });
      arm(loaded);
      options.onEvent?.({ type: "generated", files: result.files.map((file) => file.path) });
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      log(`error: ${failure.message}`);
      if (config) arm(config);
      options.onEvent?.({ type: "error", files: [], error: failure });
    } finally {
      running = false;
      if (pending) {
        pending = false;
        void runOnce();
      }
    }
  };

  const ready = runOnce();

  return {
    close(): void {
      closed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      closeWatchers();
    },
    ready,
  };
}
