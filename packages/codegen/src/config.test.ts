import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CONFIG_FILE_NAMES, findConfigFile, loadConfig } from "./config";
import { ConfigError } from "./errors";

const directories: string[] = [];

function workspace(): string {
  const directory = mkdtempSync(path.join(tmpdir(), "stellar-hooks-codegen-config-"));
  directories.push(directory);
  return directory;
}

function writeJson(filePath: string, value: unknown): string {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(value, null, 2), "utf8");
  return filePath;
}

const SPEC = [
  { type: "function", name: "balance", inputs: [{ name: "id", type: "address" }], outputs: ["i128"] },
];

afterEach(() => {
  while (directories.length > 0) {
    rmSync(directories.pop() as string, { recursive: true, force: true });
  }
});

describe("findConfigFile", () => {
  it("finds the first known config name", () => {
    const directory = workspace();
    writeJson(path.join(directory, "stellar-hooks.config.json"), { contracts: [] });

    expect(findConfigFile(directory)).toBe(path.join(directory, "stellar-hooks.config.json"));
  });

  it("prefers TypeScript over JSON", () => {
    const directory = workspace();
    writeJson(path.join(directory, "stellar-hooks.config.json"), { contracts: [] });
    writeFileSync(path.join(directory, "stellar-hooks.config.ts"), "export default { contracts: [] }");

    expect(path.basename(findConfigFile(directory) as string)).toBe("stellar-hooks.config.ts");
  });

  it("returns null when there is no config", () => {
    expect(findConfigFile(workspace())).toBeNull();
  });

  it("exposes the searched file names", () => {
    expect(CONFIG_FILE_NAMES).toContain("stellar-hooks.config.ts");
    expect(CONFIG_FILE_NAMES).toContain("stellar-hooks.config.json");
  });
});

describe("loadConfig", () => {
  it("resolves relative paths against the config directory", async () => {
    const directory = workspace();
    writeJson(path.join(directory, "specs", "token.json"), SPEC);
    const configPath = writeJson(path.join(directory, "stellar-hooks.config.json"), {
      contracts: [{ name: "token", spec: "specs/token.json", contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM" }],
    });

    const config = await loadConfig({ cwd: directory });

    expect(config.configPath).toBe(configPath);
    expect(config.rootDir).toBe(directory);
    expect(config.outDir).toBe(path.join(directory, "src/generated"));
    expect(config.contracts[0]?.specPath).toBe(path.join(directory, "specs/token.json"));
    expect(config.contracts[0]?.outputPath).toBe(path.join(directory, "src/generated/token.ts"));
    expect(config.contracts[0]?.contractId).toBe(
      "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
    );
    expect(config.contracts[0]?.include).toBeNull();
    expect(config.contracts[0]?.exclude).toEqual([]);
  });

  it("honours outDir, output, include, exclude and function modes", async () => {
    const directory = workspace();
    writeJson(path.join(directory, "token.json"), SPEC);
    writeJson(path.join(directory, "stellar-hooks.config.json"), {
      outDir: "generated",
      contracts: [
        {
          name: "token",
          spec: "./token.json",
          output: "generated/hooks/token.ts",
          include: ["balance"],
          functions: { balance: { mode: "write" } },
        },
      ],
    });

    const config = await loadConfig({ cwd: directory });

    expect(config.outDir).toBe(path.join(directory, "generated"));
    expect(config.contracts[0]?.outputPath).toBe(path.join(directory, "generated/hooks/token.ts"));
    expect(config.contracts[0]?.include).toEqual(["balance"]);
    expect(config.contracts[0]?.functions.balance).toEqual({ mode: "write" });
  });

  it("loads a CommonJS config with plugins", async () => {
    const directory = workspace();
    writeJson(path.join(directory, "token.json"), SPEC);
    writeFileSync(
      path.join(directory, "stellar-hooks.config.cjs"),
      `module.exports = {
        contracts: [{ name: "token", spec: "token.json" }],
        plugins: [{ name: "marker", transform: (file) => ({ ...file, contents: file.contents + "// plugin" }) }],
      };`,
    );

    const config = await loadConfig({ cwd: directory });

    expect(config.plugins.map((plugin) => plugin.name)).toEqual(["marker"]);
    expect(typeof config.plugins[0]?.transform).toBe("function");
  });

  const supportsTypeScript = Number(process.versions.node.split(".")[0]) >= 22;

  it.skipIf(!supportsTypeScript)("loads a TypeScript config through defineConfig", async () => {
    const directory = workspace();
    writeJson(path.join(directory, "token.json"), SPEC);
    writeFileSync(
      path.join(directory, "stellar-hooks.config.ts"),
      `type Config = { contracts: Array<{ name: string; spec: string }> };
       const defineConfig = (config: Config): Config => config;
       export default defineConfig({ contracts: [{ name: "token", spec: "token.json" }] });`,
    );

    const config = await loadConfig({ cwd: directory });
    expect(config.contracts[0]?.name).toBe("token");
  });

  it("accepts an explicit config path", async () => {
    const directory = workspace();
    writeJson(path.join(directory, "configs", "custom.json"), {
      contracts: [{ name: "token", spec: "../token.json" }],
    });
    writeJson(path.join(directory, "token.json"), SPEC);

    const config = await loadConfig({
      cwd: directory,
      configPath: "configs/custom.json",
    });

    expect(config.contracts[0]?.specPath).toBe(path.join(directory, "configs", "..", "token.json"));
  });

  it("fails when no config exists", async () => {
    await expect(loadConfig({ cwd: workspace() })).rejects.toThrow(ConfigError);
  });

  it("fails when the config path does not exist", async () => {
    const directory = workspace();
    await expect(loadConfig({ cwd: directory, configPath: "missing.json" })).rejects.toThrow(
      /does not exist/,
    );
  });

  it("rejects invalid JSON", async () => {
    const directory = workspace();
    writeFileSync(path.join(directory, "stellar-hooks.config.json"), "{ nope");

    await expect(loadConfig({ cwd: directory })).rejects.toThrow(/invalid JSON/);
  });

  it("requires at least one contract", async () => {
    const directory = workspace();
    writeJson(path.join(directory, "stellar-hooks.config.json"), { contracts: [] });

    await expect(loadConfig({ cwd: directory })).rejects.toThrow(/"contracts" must be a non-empty array/);
  });

  it("rejects duplicate contract names and outputs", async () => {
    const directory = workspace();
    writeJson(path.join(directory, "token.json"), SPEC);
    writeJson(path.join(directory, "stellar-hooks.config.json"), {
      contracts: [
        { name: "token", spec: "token.json" },
        { name: "token", spec: "token.json" },
      ],
    });

    await expect(loadConfig({ cwd: directory })).rejects.toThrow(/duplicate contract name/);

    writeJson(path.join(directory, "stellar-hooks.config.json"), {
      contracts: [
        { name: "token", spec: "token.json", output: "same.ts" },
        { name: "other", spec: "token.json", output: "same.ts" },
      ],
    });

    await expect(loadConfig({ cwd: directory })).rejects.toThrow(/which another contract also uses/);
  });

  it("validates names, contract ids, includes and excludes", async () => {
    const directory = workspace();
    writeJson(path.join(directory, "token.json"), SPEC);

    const cases: Array<[unknown, RegExp]> = [
      [[{ name: "9token", spec: "token.json" }], /must start with a letter/],
      [[{ name: "token", spec: "" }], /"spec" must be a non-empty path/],
      [[{ name: "token", spec: "token.json", contractId: "G123" }], /56-character contract address/],
      [[{ name: "token", spec: "token.json", include: ["a"], exclude: ["a"] }], /both "include" and "exclude"/],
      [[{ name: "token", spec: "token.json", functions: { balance: { mode: "readwrite" } } }], /must be "read" or "write"/],
    ];

    for (const [contracts, pattern] of cases) {
      writeJson(path.join(directory, "stellar-hooks.config.json"), { contracts });
      await expect(loadConfig({ cwd: directory })).rejects.toThrow(pattern);
    }
  });

  it("rejects invalid plugins", async () => {
    const directory = workspace();
    writeJson(path.join(directory, "token.json"), SPEC);

    writeJson(path.join(directory, "stellar-hooks.config.json"), {
      contracts: [{ name: "token", spec: "token.json" }],
      plugins: [{ name: "no-transform", transform: "nope" }],
    });
    await expect(loadConfig({ cwd: directory })).rejects.toThrow(/"transform" must be a function/);

    writeJson(path.join(directory, "stellar-hooks.config.json"), {
      contracts: [{ name: "token", spec: "token.json" }],
      plugins: [{ name: "dup" }, { name: "dup" }],
    });
    await expect(loadConfig({ cwd: directory })).rejects.toThrow(/duplicate plugin name/);
  });
});
