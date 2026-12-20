#!/usr/bin/env node

/**
 * Audit `package.json` `sideEffects` field and scan `src/` modules for
 * potential top-level side effects so bundlers can tree-shake safely (#1373).
 */

import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative } from "path";

const ROOT = process.cwd();
const SRC_DIR = join(ROOT, "src");
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf-8"));

console.log(`package.json sideEffects = ${JSON.stringify(pkg.sideEffects)}`);

if (pkg.sideEffects !== false && !Array.isArray(pkg.sideEffects)) {
  console.error("✗ Expected package.json `sideEffects` to be `false` or an explicit array.");
  process.exit(1);
}

const SKIP_DIRS = new Set(["__tests__", "__mocks__", "stories", "mocks", "examples"]);

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full, files);
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.(test|spec|stories)\.(ts|tsx)$/.test(entry)) {
      files.push(full);
    }
  }
  return files;
}

const SIDE_EFFECT_PATTERNS = [
  { name: "top-level CSS import", regex: /^import\s+["'][^"']+\.css["']/m },
  { name: "top-level console call", regex: /^console\.(log|warn|error|info)\(/m },
  { name: "top-level window mutation", regex: /^window\.[A-Za-z0-9_$]+\s*=/m },
];

const findings = [];
for (const file of walk(SRC_DIR)) {
  const code = readFileSync(file, "utf-8");
  for (const pattern of SIDE_EFFECT_PATTERNS) {
    if (pattern.regex.test(code)) {
      findings.push({ file: relative(ROOT, file), issue: pattern.name });
    }
  }
}

if (findings.length > 0) {
  console.warn("⚠ Potential top-level side effects detected:");
  for (const f of findings) {
    console.warn(`  - ${f.file}: ${f.issue}`);
  }
} else {
  console.log("✓ No obvious top-level side effects found in src/.");
}

console.log("✓ sideEffects audit complete.");
