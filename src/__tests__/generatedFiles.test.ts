/**
 * @file generatedFiles.test.ts
 * @description Guards committed generated artifacts against stale output (#1266).
 * @package stellar-hooks
 * @license MIT
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect } from "vitest";

// @ts-expect-error -- plain ESM script without type declarations
import { GENERATORS, checkGenerated } from "../../scripts/check-generated.mjs";

describe("generated files", () => {
  it("registers at least one generator", () => {
    expect(GENERATORS.length).toBeGreaterThan(0);
  });

  it("matches the committed output", () => {
    expect(checkGenerated()).toEqual([]);
  });

  it("reports a stale committed file", () => {
    const rootDir = mkdtempSync(join(tmpdir(), "stellar-hooks-stale-"));
    try {
      mkdirSync(join(rootDir, "docs"));
      writeFileSync(join(rootDir, "docs/HARDWARE_WALLET_COMPATIBILITY.md"), "stale");

      const mismatches = checkGenerated({ rootDir });

      expect(mismatches.map((mismatch: { committed: string }) => mismatch.committed)).toEqual([
        "docs/HARDWARE_WALLET_COMPATIBILITY.md",
      ]);
    } finally {
      rmSync(rootDir, { recursive: true, force: true });
    }
  });
});
