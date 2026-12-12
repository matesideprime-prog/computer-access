import { generateKeyPairSync, sign } from "node:crypto";
import { decodeLicense, LicenseError, requireFeature } from "../dist/license.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const publicPem = publicKey.export({ type: "spki", format: "pem" });

function makeLicense(payload) {
  const data = Buffer.from(JSON.stringify(payload), "utf8");
  return {
    payload: data.toString("base64url"),
    signature: sign(null, data, privateKey).toString("base64url"),
  };
}

const base = {
  v: 1,
  id: "lic_test",
  licensee: "Test Company",
  plan: "pro",
  seats: 3,
  issued: new Date().toISOString(),
  expires: new Date(Date.now() + 86_400_000).toISOString(),
  features: ["multi-pc", "scheduler"],
};

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`PASS ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${name}: ${err.message}`);
  }
}

check("valid license decodes", () => {
  const payload = decodeLicense(makeLicense(base), publicPem);
  if (payload.licensee !== "Test Company") throw new Error("wrong payload");
});

check("feature check accepts included feature", () => {
  const payload = decodeLicense(makeLicense(base), publicPem);
  requireFeature(payload, "scheduler");
});

check("feature check rejects missing feature", () => {
  const payload = decodeLicense(makeLicense(base), publicPem);
  try {
    requireFeature(payload, "ocr");
  } catch (err) {
    if (err instanceof LicenseError) return;
    throw err;
  }
  throw new Error("missing feature was accepted");
});

check("tampered payload is rejected", () => {
  const license = makeLicense(base);
  const raw = JSON.parse(Buffer.from(license.payload, "base64url").toString("utf8"));
  raw.licensee = "Attacker";
  license.payload = Buffer.from(JSON.stringify(raw), "utf8").toString("base64url");
  try {
    decodeLicense(license, publicPem);
  } catch (err) {
    if (err instanceof LicenseError) return;
    throw err;
  }
  throw new Error("tampered license was accepted");
});

check("expired license is rejected", () => {
  const expired = { ...base, expires: new Date(Date.now() - 86_400_000).toISOString() };
  try {
    decodeLicense(makeLicense(expired), publicPem);
  } catch (err) {
    if (err instanceof LicenseError) return;
    throw err;
  }
  throw new Error("expired license was accepted");
});

check("perpetual license is accepted", () => {
  decodeLicense(makeLicense({ ...base, expires: null }), publicPem);
});

console.log(`\nfailed checks: ${failed}`);
process.exit(failed === 0 ? 0 : 1);
