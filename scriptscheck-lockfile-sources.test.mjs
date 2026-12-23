import assert from "node:assert/strict";
import test from "node:test";
import { findLockfileSourceViolations } from "./check-lockfile-sources.mjs";

const workspaces = new Map([
  ["", "stellar-hooks"],
  ["packages/core", "@stellar-hooks/core"],
  ["packages/query", "@stellar-hooks/query"],
]);

function lockfile(packages) {
  return { lockfileVersion: 3, packages };
}

test("accepts npm registry packages and declared workspace links", () => {
  const violations = findLockfileSourceViolations(
    lockfile({
      "": {},
      "node_modules/example": {
        resolved: "https://registry.npmjs.org/example/-/example-1.0.0.tgz",
      },
      "node_modules/@stellar-hooks/core": {
        resolved: "packages/core",
        link: true,
      },
      "node_modules/stellar-hooks": { resolved: "", link: true },
      "packages/query": {
        devDependencies: { "stellar-hooks": "file:../.." },
      },
    }),
    workspaces,
  );

  assert.deepEqual(violations, []);
});

test("rejects non-HTTPS, alternate, and deceptive registry URLs", () => {
  for (const resolved of [
    "http://registry.npmjs.org/example.tgz",
    "https://registry.yarnpkg.com/example.tgz",
    "https://registry.npmjs.org.attacker.example/example.tgz",
    "https://registry.npmjs.org@attacker.example/example.tgz",
  ]) {
    const violations = findLockfileSourceViolations(
      lockfile({ "node_modules/example": { resolved } }),
      workspaces,
    );

    assert.equal(violations.length, 1, resolved);
    assert.match(violations[0], /unexpected resolved source/);
  }
});

test("rejects unapproved workspace links and mismatched package names", () => {
  for (const [packagePath, entry] of [
    ["node_modules/@stellar-hooks/core", { resolved: "packages/unknown", link: true }],
    ["node_modules/@stellar-hooks/query", { resolved: "packages/core", link: true }],
    ["node_modules/@stellar-hooks/core", { resolved: "../core", link: true }],
  ]) {
    const violations = findLockfileSourceViolations(
      lockfile({ [packagePath]: entry }),
      workspaces,
    );

    assert.equal(violations.length, 1);
    assert.match(violations[0], /unexpected workspace link source/);
  }
});

test("allows only the listed local workspace dependency specifications", () => {
  const violations = findLockfileSourceViolations(
    lockfile({
      "packages/query": {
        devDependencies: {
          "stellar-hooks": "file:../..",
          unexpected: "file:../../outside",
          external: "git+https://github.com/example/package.git",
        },
      },
    }),
    workspaces,
  );

  assert.equal(violations.length, 2);
  assert.match(violations[0], /file:\.\.\/\.\.\/outside/);
  assert.match(violations[1], /git\+https:\/\/github\.com/);
});

test("rejects unsupported lockfile formats", () => {
  assert.deepEqual(
    findLockfileSourceViolations({ lockfileVersion: 2, packages: {} }, workspaces),
    ["package-lock.json must use lockfileVersion 3 with a packages object."],
  );
});
