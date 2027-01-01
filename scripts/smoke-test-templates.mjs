#!/usr/bin/env node

/**
 * @file smoke-test-templates.mjs
 * @description Smoke tests every starter template: install, build, and lint.
 */

import { readdirSync, statSync, existsSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const rootDir = resolve(__dirname, "..");
const templatesDir = join(rootDir, "templates");

if (!existsSync(templatesDir)) {
  console.log("No templates directory found.");
  process.exit(0);
}

const templates = readdirSync(templatesDir).filter((file) => {
  const fullPath = join(templatesDir, file);
  return statSync(fullPath).isDirectory() && existsSync(join(fullPath, "package.json"));
});

if (templates.length === 0) {
  console.log("No templates found to test.");
  process.exit(0);
}

console.log(`\n🔍 Found ${templates.length} starter template(s) to smoke-test: ${templates.join(", ")}\n`);

let hasError = false;

// Test the code in this repo, not whatever version happens to be on npm.
const packDir = mkdtempSync(join(tmpdir(), "stellar-hooks-pack-"));
execSync(`npm pack --ignore-scripts --pack-destination "${packDir}"`, { cwd: rootDir, stdio: "inherit" });
const tarball = join(packDir, readdirSync(packDir).find((f) => f.endsWith(".tgz")));

for (const template of templates) {
  const dir = join(templatesDir, template);
  console.log(`=======================================================`);
  console.log(`🧪 Smoke-testing template: ${template}`);
  console.log(`=======================================================`);

  const manifestPath = join(dir, "package.json");
  const original = readFileSync(manifestPath, "utf8");

  try {
    const manifest = JSON.parse(original);
    manifest.dependencies["stellar-hooks"] = `file:${tarball}`;
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    console.log(`[${template}] 1/3: Installing dependencies...`);
    execSync("npm install", { cwd: dir, stdio: "inherit" });

    console.log(`[${template}] 2/3: Building project...`);
    execSync("npm run build", { cwd: dir, stdio: "inherit" });

    console.log(`[${template}] 3/3: Running linter...`);
    execSync("npm run lint", { cwd: dir, stdio: "inherit" });

    console.log(`✅ [${template}] All checks passed successfully!\n`);
  } catch (err) {
    console.error(`❌ [${template}] Smoke test failed:`, err.message);
    hasError = true;
  } finally {
    writeFileSync(manifestPath, original);
  }
}

if (hasError) {
  console.error("❌ One or more starter templates failed the smoke test.");
  process.exit(1);
} else {
  console.log("🎉 All starter templates passed the smoke test!");
  process.exit(0);
}
