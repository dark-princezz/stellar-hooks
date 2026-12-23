#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, posix, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const rootDir = resolve(fileURLToPath(new URL("..", import.meta.url)));
const dependencyFields = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
];
const sourceSpecifierPattern =
  /^(?:file:|link:|workspace:|git(?:\+|:)|https?:|ssh:|github:|gitlab:|bitbucket:|git@)/i;
const approvedLocalDependencies = new Map([
  ["packages/query", new Map([["stellar-hooks", "file:../.."]])],
  ["packages/swr", new Map([["stellar-hooks", "file:../.."]])],
  ["packages/solid", new Map([["@stellar-hooks/core", "file:../core"]])],
  ["packages/svelte", new Map([["@stellar-hooks/core", "file:../core"]])],
  ["packages/vue", new Map([["@stellar-hooks/core", "file:../core"]])],
]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function workspacePatterns(manifest) {
  const workspaces = manifest.workspaces;
  const patterns = Array.isArray(workspaces) ? workspaces : workspaces?.packages;
  if (!Array.isArray(patterns) || patterns.some((pattern) => typeof pattern !== "string")) {
    throw new Error("package.json must declare workspaces as an array of paths.");
  }
  return patterns;
}

function discoverWorkspacePackages(manifest, baseDir) {
  if (typeof manifest.name !== "string") {
    throw new Error("package.json must declare the root package name.");
  }
  const workspaces = new Map([["", manifest.name]]);
  for (const pattern of workspacePatterns(manifest)) {
    const normalized = pattern.replaceAll("\\", "/");
    const wildcardIndex = normalized.indexOf("*");
    const sources = [];

    if (wildcardIndex === -1) {
      sources.push(normalized);
    } else if (
      normalized.endsWith("/*") &&
      wildcardIndex === normalized.length - 1 &&
      !normalized.slice(0, -2).includes("*")
    ) {
      const directory = normalized.slice(0, -2);
      const absoluteDirectory = resolve(baseDir, directory);
      if (existsSync(absoluteDirectory)) {
        for (const entry of readdirSync(absoluteDirectory, { withFileTypes: true })) {
          if (entry.isDirectory()) sources.push(posix.join(directory, entry.name));
        }
      }
    } else {
      throw new Error(`Unsupported workspace pattern: ${pattern}`);
    }

    for (const source of sources) {
      const normalizedSource = posix.normalize(source);
      const absoluteSource = resolve(baseDir, normalizedSource);
      const relativeSource = posix.relative(
        baseDir.replaceAll("\\", "/"),
        absoluteSource.replaceAll("\\", "/"),
      );
      if (
        normalizedSource !== source ||
        posix.isAbsolute(source) ||
        relativeSource === ".." ||
        relativeSource.startsWith("../")
      ) {
        throw new Error(`Workspace path must be inside the repository: ${pattern}`);
      }

      const packageJsonPath = join(absoluteSource, "package.json");
      if (!existsSync(packageJsonPath)) continue;
      const packageManifest = JSON.parse(readFileSync(packageJsonPath, "utf8"));
      if (typeof packageManifest.name !== "string") {
        throw new Error(`Workspace package is missing a name: ${source}`);
      }
      workspaces.set(source, packageManifest.name);
    }
  }
  return workspaces;
}

function isNpmRegistrySource(source) {
  if (typeof source !== "string") return false;

  let url;
  try {
    url = new URL(source);
  } catch {
    return false;
  }

  return (
    url.protocol === "https:" &&
    url.hostname === "registry.npmjs.org" &&
    url.host === "registry.npmjs.org" &&
    url.username === "" &&
    url.password === "" &&
    url.search === "" &&
    url.hash === ""
  );
}

function isApprovedWorkspaceLink(packagePath, entry, workspaces) {
  if (entry.resolved === "") {
    const rootPackageName = workspaces.get("");
    return (
      rootPackageName !== undefined &&
      packagePath === `node_modules/${rootPackageName}`
    );
  }

  if (
    typeof entry.resolved !== "string" ||
    entry.resolved.includes("\\") ||
    posix.normalize(entry.resolved) !== entry.resolved
  ) {
    return false;
  }

  const packageName = workspaces.get(entry.resolved);
  return (
    packagePath.startsWith("node_modules/") &&
    packageName !== undefined &&
    packagePath === `node_modules/${packageName}`
  );
}

export function findLockfileSourceViolations(lockfile, workspaces) {
  if (lockfile?.lockfileVersion !== 3 || !isRecord(lockfile.packages)) {
    return ["package-lock.json must use lockfileVersion 3 with a packages object."];
  }

  const violations = [];
  for (const [packagePath, entry] of Object.entries(lockfile.packages)) {
    if (!isRecord(entry)) {
      violations.push(`${packagePath || "<root>"}: package entry is not an object.`);
      continue;
    }

    if (entry.link === true) {
      if (!isApprovedWorkspaceLink(packagePath, entry, workspaces)) {
        violations.push(
          `${packagePath}: unexpected workspace link source ${JSON.stringify(entry.resolved)}.`,
        );
      }
    } else if (
      Object.hasOwn(entry, "resolved") &&
      !isNpmRegistrySource(entry.resolved)
    ) {
      violations.push(
        `${packagePath || "<root>"}: unexpected resolved source ${JSON.stringify(entry.resolved)}.`,
      );
    }

    for (const field of dependencyFields) {
      const dependencies = entry[field];
      if (dependencies === undefined) continue;
      if (!isRecord(dependencies)) {
        violations.push(`${packagePath || "<root>"}: ${field} must be an object.`);
        continue;
      }

      for (const [name, specifier] of Object.entries(dependencies)) {
        if (
          typeof specifier !== "string" ||
          !sourceSpecifierPattern.test(specifier)
        ) {
          continue;
        }

        const allowedSpecifier = approvedLocalDependencies.get(packagePath)?.get(name);
        if (specifier.startsWith("file:") && specifier === allowedSpecifier) continue;

        violations.push(
          `${packagePath || "<root>"}: unexpected ${field} source for ${name}: ${JSON.stringify(specifier)}.`,
        );
      }
    }
  }

  return violations;
}

function main() {
  try {
    const packageManifest = JSON.parse(readFileSync(join(rootDir, "package.json"), "utf8"));
    const lockfile = JSON.parse(readFileSync(join(rootDir, "package-lock.json"), "utf8"));
    const workspaces = discoverWorkspacePackages(packageManifest, rootDir);
    const violations = findLockfileSourceViolations(lockfile, workspaces);

    if (violations.length > 0) {
      console.error(`Lockfile source check failed with ${violations.length} issue(s):`);
      for (const violation of violations) console.error(`  ${violation}`);
      process.exitCode = 1;
      return;
    }

    console.log("All lockfile package sources are approved.");
  } catch (error) {
    console.error(`Unable to check lockfile sources: ${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) main();
