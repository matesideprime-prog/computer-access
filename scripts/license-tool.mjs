#!/usr/bin/env node
// Offline license tooling for the commercial Pro edition.
//
//   node scripts/license-tool.mjs generate [--dir <keys-dir>]
//   node scripts/license-tool.mjs issue --licensee "Acme" --plan pro --days 365 \
//        [--features multi-pc,scheduler] [--out license.json] [--dir <keys-dir>]
//   node scripts/license-tool.mjs verify --license license.json [--dir <keys-dir>]
//
// The private key never goes into the repository. Back it up: without it you
// cannot issue new licenses.
import { generateKeyPairSync, sign, verify } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const DEFAULT_DIR = join(homedir(), ".computer-access-license");

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        out[key] = next;
        i++;
      } else {
        out[key] = true;
      }
    } else {
      out._.push(arg);
    }
  }
  return out;
}

function encode(payload) {
  return Buffer.from(JSON.stringify(payload), "utf8");
}

function main() {
  const [command] = process.argv.slice(2);
  const args = parseArgs(process.argv.slice(3));
  const dir = resolve(args.dir ?? DEFAULT_DIR);
  const privatePath = join(dir, "private.pem");
  const publicPath = join(dir, "public.pem");

  if (command === "generate") {
    if (existsSync(privatePath)) {
      console.log(`Keys already exist in ${dir}`);
      console.log(readFileSync(publicPath, "utf8"));
      return;
    }
    mkdirSync(dir, { recursive: true });
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    writeFileSync(privatePath, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
    writeFileSync(publicPath, publicKey.export({ type: "spki", format: "pem" }));
    console.log(`Generated keys in ${dir}`);
    console.log("\nPublic key (safe to embed in the Pro package):\n");
    console.log(readFileSync(publicPath, "utf8"));
    console.log("Keep private.pem secret and backed up.");
    return;
  }

  if (command === "issue") {
    if (!existsSync(privatePath)) {
      console.error(`Private key not found: ${privatePath}\nRun: node scripts/license-tool.mjs generate`);
      process.exit(1);
    }
    const licensee = String(args.licensee ?? "").trim();
    if (!licensee) {
      console.error("Pass --licensee \"Company or person\".");
      process.exit(1);
    }
    const plan = String(args.plan ?? "pro");
    const days = Number(args.days ?? 365);
    const issued = new Date();
    const expires = args.perpetual ? null : new Date(issued.getTime() + days * 86_400_000);
    const features = String(args.features ?? "")
      .split(",")
      .map((f) => f.trim())
      .filter(Boolean);
    const payload = {
      v: 1,
      id: args.id ?? `lic_${issued.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}_${Math.random().toString(36).slice(2, 8)}`,
      licensee,
      plan,
      seats: Number(args.seats ?? 1),
      issued: issued.toISOString(),
      expires: expires ? expires.toISOString() : null,
      features,
    };
    const data = encode(payload);
    const signature = sign(null, data, readFileSync(privatePath, "utf8"));
    const license = { payload: data.toString("base64url"), signature: signature.toString("base64url") };
    const out = resolve(args.out ?? `license-${licensee.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.json`);
    writeFileSync(out, JSON.stringify(license, null, 2) + "\n", "utf8");
    console.log(`Issued ${plan} license for ${licensee}`);
    console.log(`Expires: ${payload.expires ?? "never"}`);
    console.log(`File: ${out}`);
    return;
  }

  if (command === "verify" || command === "inspect") {
    const file = args.license;
    if (!file) {
      console.error("Pass --license <file>.");
      process.exit(1);
    }
    const license = JSON.parse(readFileSync(resolve(file), "utf8"));
    const data = Buffer.from(license.payload, "base64url");
    const signature = Buffer.from(license.signature, "base64url");
    const publicKey = readFileSync(publicPath, "utf8");
    const valid = verify(null, data, publicKey, signature);
    const payload = JSON.parse(data.toString("utf8"));
    console.log(`signature: ${valid ? "VALID" : "INVALID"}`);
    console.log(JSON.stringify(payload, null, 2));
    if (!valid) process.exit(1);
    if (payload.expires && Date.parse(payload.expires) < Date.now()) {
      console.log("status: EXPIRED");
      process.exit(1);
    }
    console.log("status: active");
    return;
  }

  console.log(`Usage:
  node scripts/license-tool.mjs generate [--dir <dir>]
  node scripts/license-tool.mjs issue --licensee "Name" --plan pro --days 365 [--features a,b] [--out file]
  node scripts/license-tool.mjs verify --license file [--dir <dir>]`);
}

main();
