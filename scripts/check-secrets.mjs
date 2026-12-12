#!/usr/bin/env node
// Scans every git-tracked file for obvious secrets. Run manually with
// `npm run check:secrets`, in CI, and from the pre-commit hook.
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const MAX_BYTES = 2 * 1024 * 1024;

const RULES = [
  { name: "private key block", re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: "AWS access key id", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: "GitHub token", re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b/ },
  { name: "GitLab token", re: /\bglpat-[A-Za-z0-9_-]{20,}\b/ },
  { name: "Slack token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: "OpenAI key", re: /\bsk-[A-Za-z0-9]{32,}\b/ },
  { name: "Anthropic key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/ },
  { name: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "Stripe secret key", re: /\bsk_(?:live|test)_[0-9A-Za-z]{16,}\b/ },
  { name: "JWT", re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
];

const FORBIDDEN_NAMES = /^(?:\.env(?:\..*)?|id_rsa|id_ed25519|\.npmrc|\.pypirc|\.netrc|credentials\.json|secrets?\.(?:json|ya?ml|txt))$/i;
const SKIP = /^(?:node_modules|dist|\.git)\//;

function trackedFiles() {
  try {
    const out = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return out.split("\0").filter(Boolean);
  } catch {
    console.error("check-secrets: not a git repository or git is unavailable; nothing to scan");
    process.exit(0);
  }
}

const findings = [];

for (const file of trackedFiles()) {
  if (SKIP.test(file.replace(/\\/g, "/"))) continue;
  const name = file.split(/[\\/]/).pop() ?? "";
  if (FORBIDDEN_NAMES.test(name) && name !== ".env.example") {
    findings.push(`${file}: forbidden secret-bearing filename`);
    continue;
  }
  let size = 0;
  try {
    size = statSync(file).size;
  } catch {
    continue;
  }
  if (size > MAX_BYTES) continue;
  let text = "";
  try {
    text = readFileSync(join(process.cwd(), file), "utf8");
  } catch {
    continue;
  }
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const rule of RULES) {
      if (rule.re.test(line)) findings.push(`${file}:${i + 1}: ${rule.name}`);
    }
  });
}

if (findings.length) {
  console.error("check-secrets: potential secrets found:");
  for (const finding of findings) console.error("  " + finding);
  console.error("Remove them from the files and rotate the exposed credentials.");
  process.exit(1);
}

console.log("check-secrets: no secrets found in tracked files");
