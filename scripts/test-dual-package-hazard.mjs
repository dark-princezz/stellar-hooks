#!/usr/bin/env node

/**
 * Test for the dual ESM and CJS package hazard (#1372).
 *
 * Verifies that:
 * 1. `package.json` defines both `import` and `require` export conditions.
 * 2. When `dist/` is built, importing the package through both ESM (`import()`)
 *    and CJS (`createRequire()`) exposes compatible shared identifiers/enums
 *    and does not silently diverge on exported state.
 */

import { existsSync, readFileSync } from "fs";
import { createRequire } from "module";
import { join } from "path";
import { pathToFileURL } from "url";

const ROOT = process.cwd();
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf-8"));
const require = createRequire(import.meta.url);

let failed = false;

const rootExport = pkg.exports?.["."];
if (!rootExport?.import?.default || !rootExport?.require?.default) {
  console.error("✗ package.json exports['.'] must define both import and require entries.");
  process.exit(1);
}

const esmPath = join(ROOT, rootExport.import.default);
const cjsPath = join(ROOT, rootExport.require.default);

if (!existsSync(esmPath) || !existsSync(cjsPath)) {
  console.log("ℹ Built dist files not found; verified package.json dual-export structure only.");
  console.log(`  import -> ${rootExport.import.default}`);
  console.log(`  require -> ${rootExport.require.default}`);
  process.exit(0);
}

const esmMod = await import(pathToFileURL(esmPath).href);
const cjsMod = require(cjsPath);

// Verify shared enum/constant shape matches between ESM and CJS builds
if (esmMod.ErrorCode && cjsMod.ErrorCode) {
  const esmKeys = Object.keys(esmMod.ErrorCode).sort();
  const cjsKeys = Object.keys(cjsMod.ErrorCode).sort();
  if (JSON.stringify(esmKeys) !== JSON.stringify(cjsKeys)) {
    console.error("✗ ErrorCode keys differ between ESM and CJS builds.");
    failed = true;
  } else {
    console.log("✓ ErrorCode matches between ESM and CJS builds.");
  }
}

// Verify React context identity if both expose it (classic dual-package hazard)
if (esmMod.StellarContext && cjsMod.StellarContext) {
  if (esmMod.StellarContext !== cjsMod.StellarContext) {
    console.warn("⚠ Dual-package hazard detected: StellarContext differs between ESM and CJS.");
    failed = true;
  } else {
    console.log("✓ StellarContext reference is shared between ESM and CJS builds.");
  }
}

if (failed) {
  process.exit(1);
}

console.log("✓ Dual ESM/CJS package hazard check passed.");
