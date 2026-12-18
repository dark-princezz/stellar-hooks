#!/usr/bin/env node
/**
 * Verifies that committed generated files match a fresh generation.
 *
 * Each generator writes its output into a temporary directory; the committed
 * file is then compared byte-for-byte. Add an entry to `GENERATORS` when a new
 * file becomes generated so CI catches stale output.
 *
 *   node scripts/check-generated.mjs           # check (CI)
 *   node scripts/check-generated.mjs --write   # update committed outputs
 */
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  renderTable,
  syncDoc,
  validate,
} from "./check-hardware-matrix.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * @typedef {Object} GeneratedOutput
 * @property {string} committed Repository-relative path of the committed file.
 * @property {string} generated Absolute path of the freshly generated file.
 *
 * @typedef {Object} Generator
 * @property {string} name
 * @property {(outDir: string) => GeneratedOutput[]} generate
 */

/** @type {Generator[]} */
export const GENERATORS = [
  {
    name: "hardware-wallet-matrix",
    generate(outDir) {
      const data = JSON.parse(
        readFileSync(join(root, "docs/hardware-wallet-matrix.json"), "utf8"),
      );
      const errors = validate(data);
      if (errors.length) {
        throw new Error(`Hardware wallet matrix is invalid:\n- ${errors.join("\n- ")}`);
      }

      const template = readFileSync(
        join(root, "docs/HARDWARE_WALLET_COMPATIBILITY.md"),
        "utf8",
      );
      const generated = join(outDir, "HARDWARE_WALLET_COMPATIBILITY.md");
      writeFileSync(generated, syncDoc(template, renderTable(data)));

      return [
        {
          committed: "docs/HARDWARE_WALLET_COMPATIBILITY.md",
          generated,
        },
      ];
    },
  },
];

/**
 * Regenerate every artifact into a temporary directory and compare it with the
 * committed copy.
 *
 * @param {{ rootDir?: string, generators?: Generator[] }} [options]
 * @returns {{ committed: string, expected: string }[]} Stale or missing outputs.
 */
export function checkGenerated({ rootDir = root, generators = GENERATORS } = {}) {
  const outDir = mkdtempSync(join(tmpdir(), "stellar-hooks-generated-"));
  const mismatches = [];

  try {
    for (const generator of generators) {
      for (const { committed, generated } of generator.generate(outDir)) {
        const committedPath = join(rootDir, committed);
        if (!existsSync(committedPath)) {
          mismatches.push({ committed, expected: readFileSync(generated, "utf8") });
          continue;
        }
        const actual = readFileSync(committedPath, "utf8");
        const expected = readFileSync(generated, "utf8");
        if (actual !== expected) {
          mismatches.push({ committed, expected });
        }
      }
    }
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }

  return mismatches;
}

/**
 * Regenerate every artifact and write it to its committed path.
 *
 * @param {{ rootDir?: string, generators?: Generator[] }} [options]
 * @returns {string[]} The files that were written.
 */
export function writeGenerated({ rootDir = root, generators = GENERATORS } = {}) {
  const outDir = mkdtempSync(join(tmpdir(), "stellar-hooks-generated-"));
  const written = [];

  try {
    for (const generator of generators) {
      for (const { committed, generated } of generator.generate(outDir)) {
        writeFileSync(join(rootDir, committed), readFileSync(generated, "utf8"));
        written.push(committed);
      }
    }
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }

  return written;
}

function main() {
  if (process.argv.includes("--write")) {
    const written = writeGenerated();
    console.log(`Regenerated ${written.length} file(s): ${written.join(", ")}`);
    return;
  }

  const mismatches = checkGenerated();
  if (mismatches.length > 0) {
    console.error("Generated files are out of date:");
    for (const { committed } of mismatches) {
      console.error(`  - ${committed}`);
    }
    console.error("\nRun `npm run generate` and commit the result.");
    process.exit(1);
  }

  console.log(`Generated files OK (${GENERATORS.length} generator(s)).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
