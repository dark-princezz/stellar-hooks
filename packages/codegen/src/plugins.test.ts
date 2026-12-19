import { afterEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CodegenError } from "./errors";
import { applyPlugins } from "./plugins";
import type { CodegenPlugin, GeneratedFile, ResolvedConfig } from "./types";

const directories: string[] = [];

function workspace(): string {
  const directory = mkdtempSync(path.join(tmpdir(), "stellar-hooks-codegen-plugins-"));
  directories.push(directory);
  return directory;
}

afterEach(() => {
  while (directories.length > 0) {
    rmSync(directories.pop() as string, { recursive: true, force: true });
  }
});

function config(outDir: string, plugins: CodegenPlugin[] = []): ResolvedConfig {
  return {
    rootDir: outDir,
    configPath: path.join(outDir, "stellar-hooks.config.json"),
    outDir,
    contracts: [],
    plugins,
  };
}

function file(outDir: string, contents = "export const a = 1;\n"): GeneratedFile {
  return {
    path: path.join(outDir, "token.ts"),
    relativePath: "token.ts",
    contents,
    contract: "token",
  };
}

describe("applyPlugins", () => {
  it("rewrites generated output", async () => {
    const outDir = workspace();
    const wrapReads: CodegenPlugin = {
      name: "cache-wrapper",
      transform: (generated) => ({
        ...generated,
        contents: generated.contents
          .replace('from "stellar-hooks"', 'from "./cached"')
          .replace("useSorobanRead", "useCachedSorobanRead"),
      }),
    };

    const result = await applyPlugins(
      [file(outDir, 'import { useSorobanRead } from "stellar-hooks";\n')],
      config(outDir, [wrapReads]),
    );

    expect(result[0]?.contents).toContain('from "./cached"');
    expect(result[0]?.contents).toContain("useCachedSorobanRead");
  });

  it("runs plugins in declaration order", async () => {
    const outDir = workspace();
    const order: string[] = [];
    const plugin = (name: string): CodegenPlugin => ({
      name,
      transform: (generated) => {
        order.push(name);
        return { ...generated, contents: `${generated.contents}// ${name}\n` };
      },
    });

    const result = await applyPlugins([file(outDir)], config(outDir, [plugin("first"), plugin("second")]));

    expect(order).toEqual(["first", "second"]);
    expect(result[0]?.contents.endsWith("// first\n// second\n")).toBe(true);
  });

  it("drops a file when a plugin returns null", async () => {
    const outDir = workspace();
    const skipBarrel: CodegenPlugin = {
      name: "skip-barrel",
      transform: (generated) => (generated.relativePath === "index.ts" ? null : generated),
    };

    const barrel: GeneratedFile = {
      path: path.join(outDir, "index.ts"),
      relativePath: "index.ts",
      contents: 'export * from "./token";\n',
      contract: null,
    };

    const result = await applyPlugins([file(outDir), barrel], config(outDir, [skipBarrel]));

    expect(result.map((generated) => generated.relativePath)).toEqual(["token.ts"]);
  });

  it("keeps files a plugin does not touch", async () => {
    const outDir = workspace();
    const noop: CodegenPlugin = { name: "noop" };
    const result = await applyPlugins([file(outDir)], config(outDir, [noop]));

    expect(result[0]?.contents).toBe("export const a = 1;\n");
  });

  it("writes extra files from afterGenerate", async () => {
    const outDir = workspace();
    const emitClient: CodegenPlugin = {
      name: "emit-client",
      afterGenerate: async (context) => {
        await context.writeFile("client.ts", "export const client = {};\n");
      },
    };

    await applyPlugins([file(outDir)], config(outDir, [emitClient]));

    expect(readFileSync(path.join(outDir, "client.ts"), "utf8")).toBe("export const client = {};\n");
  });

  it("does not write extra files in a dry run", async () => {
    const outDir = workspace();
    const emitClient: CodegenPlugin = {
      name: "emit-client",
      afterGenerate: async (context) => {
        await context.writeFile("client.ts", "export const client = {};\n");
      },
    };

    await applyPlugins([file(outDir)], config(outDir, [emitClient]), { dryRun: true });

    expect(existsSync(path.join(outDir, "client.ts"))).toBe(false);
  });

  it("refuses to write outside the output directory", async () => {
    const outDir = workspace();
    const escape: CodegenPlugin = {
      name: "escape",
      afterGenerate: async (context) => {
        await context.writeFile("../escaped.ts", "nope");
      },
    };

    await expect(applyPlugins([file(outDir)], config(outDir, [escape]))).rejects.toThrow(
      /outside the output directory/,
    );
    expect(existsSync(path.join(outDir, "..", "escaped.ts"))).toBe(false);
  });

  it("wraps plugin failures with the plugin name", async () => {
    const outDir = workspace();
    const broken: CodegenPlugin = {
      name: "broken",
      transform: () => {
        throw new Error("boom");
      },
    };

    await expect(applyPlugins([file(outDir)], config(outDir, [broken]))).rejects.toThrow(
      /plugin "broken" failed on token.ts: boom/,
    );

    const invalid: CodegenPlugin = {
      name: "invalid",
      transform: () => ({ path: 1 } as unknown as GeneratedFile),
    };

    await expect(applyPlugins([file(outDir)], config(outDir, [invalid]))).rejects.toThrow(
      CodegenError,
    );
  });
});
