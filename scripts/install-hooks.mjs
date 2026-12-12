#!/usr/bin/env node
// Installs a pre-commit hook that runs the secret scanner.
// Runs automatically from `npm install` via the "prepare" script.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function gitDir() {
  try {
    return execFileSync("git", ["rev-parse", "--git-dir"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

const dir = gitDir();
if (!dir) {
  console.log("install-hooks: not a git checkout, skipping hooks");
  process.exit(0);
}

const hooksDir = join(dir, "hooks");
const hookPath = join(hooksDir, "pre-commit");
const hook = `#!/bin/sh
# Installed by scripts/install-hooks.mjs
node scripts/check-secrets.mjs || {
  echo "pre-commit: secret scan failed; commit blocked." >&2
  exit 1
}
`;

try {
  mkdirSync(hooksDir, { recursive: true });
  if (existsSync(hookPath)) {
    const existing = readFileSync(hookPath, "utf8");
    if (!existing.includes("scripts/check-secrets.mjs")) {
      console.log(`install-hooks: ${hookPath} already exists, leaving it untouched`);
      process.exit(0);
    }
  }
  writeFileSync(hookPath, hook, "utf8");
  try {
    chmodSync(hookPath, 0o755);
  } catch {
    /* Windows does not need the executable bit */
  }
  console.log(`install-hooks: pre-commit secret scan installed at ${hookPath}`);
} catch (err) {
  console.log(`install-hooks: could not install hook: ${err.message}`);
}
