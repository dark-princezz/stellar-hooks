#!/usr/bin/env node

/**
 * Test TypeScript type resolution under both `node16` and `bundler`
 * moduleResolution modes (#1374).
 */

import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { execSync } from "child_process";
import { tmpdir } from "os";
import { join } from "path";

const MODES = ["node16", "bundler"];
const ROOT = process.cwd();

const sampleConsumer = `
import { ErrorCode, StellarHookError } from "stellar-hooks";

const err = new StellarHookError("test", { code: ErrorCode.ACCOUNT_NOT_FOUND });
export const fix: string | undefined = err.suggestedFix;
`;

let failed = false;

for (const mode of MODES) {
  const dir = mkdtempSync(join(tmpdir(), `stellar-hooks-types-${mode}-`));
  try {
    writeFileSync(join(dir, "consumer.ts"), sampleConsumer);
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify(
        {
          compilerOptions: {
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            module: mode === "node16" ? "Node16" : "ESNext",
            moduleResolution: mode === "node16" ? "Node16" : "Bundler",
            baseUrl: ".",
            paths: {
              "stellar-hooks": [join(ROOT, "src/index.ts")],
            },
          },
          include: ["consumer.ts"],
        },
        null,
        2
      )
    );

    execSync("npx tsc -p tsconfig.json", { cwd: dir, stdio: "pipe" });
    console.log(`✓ Type resolution passed under moduleResolution: "${mode}"`);
  } catch (err) {
    console.error(`✗ Type resolution failed under moduleResolution: "${mode}"`);
    console.error(err.stdout?.toString() || err.message);
    failed = true;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (failed) {
  process.exit(1);
}
