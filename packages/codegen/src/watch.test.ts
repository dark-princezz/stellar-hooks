import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { watchConfig, type WatchEvent, type Watcher } from "./watch";

const directories: string[] = [];
const watchers: Watcher[] = [];

function workspace(): string {
  const directory = mkdtempSync(path.join(tmpdir(), "stellar-hooks-codegen-watch-"));
  directories.push(directory);
  return directory;
}

function spec(functionNames: string[]): string {
  return JSON.stringify(
    functionNames.map((name) => ({
      type: "function",
      name,
      inputs: [],
      outputs: ["i128"],
    })),
  );
}

function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const startedAt = Date.now();

  return new Promise((resolve, reject) => {
    const tick = () => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - startedAt > timeoutMs) {
        reject(new Error("timed out waiting for a regeneration"));
        return;
      }
      setTimeout(tick, 25);
    };
    tick();
  });
}

afterEach(() => {
  while (watchers.length > 0) watchers.pop()?.close();
  while (directories.length > 0) {
    rmSync(directories.pop() as string, { recursive: true, force: true });
  }
});

describe("watchConfig", () => {
  it("generates once, then regenerates when the spec changes", async () => {
    const directory = workspace();
    mkdirSync(path.join(directory, "specs"), { recursive: true });
    const specPath = path.join(directory, "specs", "token.json");
    writeFileSync(specPath, spec(["balance"]));
    writeFileSync(
      path.join(directory, "stellar-hooks.config.json"),
      JSON.stringify({ contracts: [{ name: "token", spec: "specs/token.json" }] }),
    );

    const events: WatchEvent[] = [];
    const watcher = watchConfig({
      cwd: directory,
      debounceMs: 20,
      onEvent: (event) => events.push(event),
    });
    watchers.push(watcher);

    await watcher.ready;

    const outputPath = path.join(directory, "src", "generated", "token.ts");
    expect(events.map((event) => event.type)).toEqual(["generated"]);
    expect(readFileSync(outputPath, "utf8")).toContain("useTokenBalance");
    expect(readFileSync(outputPath, "utf8")).not.toContain("useTokenTransfer");

    writeFileSync(specPath, spec(["balance", "transfer"]));

    await waitFor(() => events.filter((event) => event.type === "generated").length >= 2);
    await waitFor(() => readFileSync(outputPath, "utf8").includes("useTokenTransfer"));
  });

  it("reloads the config so new contracts are picked up", async () => {
    const directory = workspace();
    mkdirSync(path.join(directory, "specs"), { recursive: true });
    writeFileSync(path.join(directory, "specs", "token.json"), spec(["balance"]));
    writeFileSync(path.join(directory, "specs", "counter.json"), spec(["count"]));

    const configPath = path.join(directory, "stellar-hooks.config.json");
    writeFileSync(configPath, JSON.stringify({ contracts: [{ name: "token", spec: "specs/token.json" }] }));

    const events: WatchEvent[] = [];
    const watcher = watchConfig({ cwd: directory, debounceMs: 20, onEvent: (event) => events.push(event) });
    watchers.push(watcher);
    await watcher.ready;

    writeFileSync(
      configPath,
      JSON.stringify({
        contracts: [
          { name: "token", spec: "specs/token.json" },
          { name: "counter", spec: "specs/counter.json" },
        ],
      }),
    );

    const counterPath = path.join(directory, "src", "generated", "counter.ts");
    await waitFor(() => events.filter((event) => event.type === "generated").length >= 2);
    await waitFor(() => {
      try {
        return readFileSync(counterPath, "utf8").includes("useCounterCount");
      } catch {
        return false;
      }
    });
  });

  it("reports errors and recovers on the next change", async () => {
    const directory = workspace();
    mkdirSync(path.join(directory, "specs"), { recursive: true });
    const specPath = path.join(directory, "specs", "token.json");
    writeFileSync(specPath, spec(["balance"]));
    writeFileSync(
      path.join(directory, "stellar-hooks.config.json"),
      JSON.stringify({ contracts: [{ name: "token", spec: "specs/token.json" }] }),
    );

    const events: WatchEvent[] = [];
    const watcher = watchConfig({ cwd: directory, debounceMs: 20, onEvent: (event) => events.push(event) });
    watchers.push(watcher);
    await watcher.ready;

    writeFileSync(specPath, "{ not json");

    await waitFor(() => events.some((event) => event.type === "error"));
    expect(events.find((event) => event.type === "error")?.error?.message).toMatch(/invalid JSON/);

    writeFileSync(specPath, spec(["balance", "transfer"]));

    await waitFor(() => events.filter((event) => event.type === "generated").length >= 2);
    expect(readFileSync(path.join(directory, "src", "generated", "token.ts"), "utf8")).toContain(
      "useTokenTransfer",
    );
  });

  it("stops regenerating after close", async () => {
    const directory = workspace();
    mkdirSync(path.join(directory, "specs"), { recursive: true });
    const specPath = path.join(directory, "specs", "token.json");
    writeFileSync(specPath, spec(["balance"]));
    writeFileSync(
      path.join(directory, "stellar-hooks.config.json"),
      JSON.stringify({ contracts: [{ name: "token", spec: "specs/token.json" }] }),
    );

    const events: WatchEvent[] = [];
    const watcher = watchConfig({ cwd: directory, debounceMs: 20, onEvent: (event) => events.push(event) });
    await watcher.ready;

    watcher.close();
    writeFileSync(specPath, spec(["balance", "transfer"]));

    await new Promise((resolve) => setTimeout(resolve, 250));

    expect(events.filter((event) => event.type === "generated")).toHaveLength(1);
    expect(readFileSync(path.join(directory, "src", "generated", "token.ts"), "utf8")).not.toContain(
      "useTokenTransfer",
    );
  });
});
