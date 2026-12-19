#!/usr/bin/env node

/**
 * @file cli.js
 * @description CLI entry point for @stellar-hooks/codegen.
 */

const path = require("node:path");

function loadCli() {
  const candidates = [
    path.join(__dirname, "../dist/cli.js"),
    path.join(__dirname, "../dist/cli.cjs"),
  ];

  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch (error) {
      if (error.code !== "MODULE_NOT_FOUND") throw error;
    }
  }

  console.error(
    "Could not find the compiled CLI. Run `npm run build` in packages/codegen first.",
  );
  process.exit(1);
}

const { main } = loadCli();

main(process.argv.slice(2))
  .then((code) => {
    if (typeof code === "number") process.exitCode = code;
  })
  .catch((error) => {
    console.error(error && error.message ? error.message : error);
    process.exitCode = 1;
  });
