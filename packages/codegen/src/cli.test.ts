import { afterEach, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { main, parseArgs, usage } from "./cli";

const directories: string[] = [];

function workspace(): string {
  const directory = mkdtempSync(path.join(tmpdir(), "stellar-hooks-codegen-cli-"));
  directories.push(directory);
  return directory;
}

function project(): string {
  const directory = workspace();
  mkdirSync(path.join(directory, "specs"), { recursive: true });
  writeFileSync(
    path.join(directory, "specs", "token.json"),
    JSON.stringify([
      { type: "function", name: "balance", inputs: [{ name: "id", type: "address" }], outputs: ["i128"] },
    ]),
  );
  writeFileSync(
    path.join(directory, "stellar-hooks.config.json"),
    JSON.stringify({ contracts: [{ name: "token", spec: "specs/token.json" }] }),
  );
  return directory;
}

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: {
      out: (message: string) => out.push(message),
      err: (message: string) => err.push(message),
    },
  };
}

afterEach(() => {
  while (directories.length > 0) {
    rmSync(directories.pop() as string, { recursive: true, force: true });
  }
});

describe("parseArgs", () => {
  it("defaults to generate", () => {
    expect(parseArgs([])).toEqual({ command: "generate", dryRun: false, quiet: false });
  });

  it("reads commands and options", () => {
    expect(
      parseArgs(["watch", "--config", "cfg.json", "--cwd", "/tmp/app", "--dry-run", "--quiet"]),
    ).toEqual({
      command: "watch",
      config: "cfg.json",
      cwd: "/tmp/app",
      dryRun: true,
      quiet: true,
    });
  });

  it("supports help and version flags", () => {
    expect(parseArgs(["--help"]).command).toBe("help");
    expect(parseArgs(["-h"]).command).toBe("help");
    expect(parseArgs(["--version"]).command).toBe("version");
  });

  it("rejects unknown arguments", () => {
    expect(() => parseArgs(["deploy"])).toThrow(/unknown command "deploy"/);
    expect(() => parseArgs(["--nope"])).toThrow(/unknown option "--nope"/);
  });
});

describe("main", () => {
  it("prints usage", async () => {
    const output = capture();
    const code = await main(["--help"], output.io);

    expect(code).toBe(0);
    expect(output.out.join("\n")).toContain("stellar-hooks-codegen");
    expect(usage()).toContain("--dry-run");
  });

  it("prints the version", async () => {
    const output = capture();
    const code = await main(["--version"], output.io);

    expect(code).toBe(0);
    expect(output.out[0]).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("generates hooks from the config in --cwd", async () => {
    const directory = project();
    const output = capture();

    const code = await main(["generate", "--cwd", directory], output.io);

    expect(code).toBe(0);
    expect(existsSync(path.join(directory, "src", "generated", "token.ts"))).toBe(true);
    expect(readFileSync(path.join(directory, "src", "generated", "token.ts"), "utf8")).toContain(
      "useTokenBalance",
    );
    expect(output.out.join("\n")).toContain("2 file(s) generated");
  });

  it("writes nothing with --dry-run", async () => {
    const directory = project();
    const output = capture();

    const code = await main(["generate", "--cwd", directory, "--dry-run"], output.io);

    expect(code).toBe(0);
    expect(existsSync(path.join(directory, "src", "generated"))).toBe(false);
    expect(output.out.join("\n")).toContain("2 file(s) would be generated");
  });

  it("honours an explicit --config path", async () => {
    const directory = project();
    const configPath = path.join(directory, "custom.config.json");
    writeFileSync(
      configPath,
      JSON.stringify({ contracts: [{ name: "token", spec: "specs/token.json" }] }),
    );
    const output = capture();

    const code = await main(["generate", "--cwd", directory, "--config", "custom.config.json"], output.io);

    expect(code).toBe(0);
    expect(existsSync(path.join(directory, "src", "generated", "token.ts"))).toBe(true);
  });

  it("stays quiet with --quiet", async () => {
    const directory = project();
    const output = capture();

    const code = await main(["generate", "--cwd", directory, "--quiet"], output.io);

    expect(code).toBe(0);
    expect(output.out).toEqual([]);
  });

  it("reports failures on stderr and returns 1", async () => {
    const directory = workspace();
    const output = capture();

    const code = await main(["generate", "--cwd", directory], output.io);

    expect(code).toBe(1);
    expect(output.err.join("\n")).toMatch(/no config file found/);
  });

  it("returns 1 for unknown options", async () => {
    const output = capture();
    const code = await main(["--nope"], output.io);

    expect(code).toBe(1);
    expect(output.err.join("\n")).toContain('unknown option "--nope"');
  });
});
