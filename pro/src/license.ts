import { createPublicKey, verify as cryptoVerify } from "node:crypto";
import { readFileSync } from "node:fs";

/** Public key of the license issuer. The matching private key stays offline. */
export const LICENSE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAgXTSB2iFlgsrHTV+eXvuF1TkejG9SiPgmVsogEzQy5c=
-----END PUBLIC KEY-----
`;

export type LicensePlan = "pro" | "team";

export interface LicensePayload {
  v: 1;
  id: string;
  licensee: string;
  plan: LicensePlan;
  seats: number;
  issued: string;
  expires: string | null;
  features: string[];
}

export interface LicenseFile {
  payload: string;
  signature: string;
}

export class LicenseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LicenseError";
  }
}

/**
 * Verifies an offline license file. Throws LicenseError when the signature is
 * invalid, the payload is malformed, or the license has expired.
 */
export function decodeLicense(file: LicenseFile, publicKeyPem = LICENSE_PUBLIC_KEY): LicensePayload {
  if (!file || typeof file.payload !== "string" || typeof file.signature !== "string") {
    throw new LicenseError("license file must contain payload and signature");
  }
  let data: Buffer;
  let signature: Buffer;
  try {
    data = Buffer.from(file.payload, "base64url");
    signature = Buffer.from(file.signature, "base64url");
  } catch {
    throw new LicenseError("license payload is not valid base64url");
  }
  const ok = cryptoVerify(null, data, createPublicKey(publicKeyPem), signature);
  if (!ok) throw new LicenseError("license signature is invalid");

  let payload: LicensePayload;
  try {
    payload = JSON.parse(data.toString("utf8")) as LicensePayload;
  } catch {
    throw new LicenseError("license payload is not valid JSON");
  }
  if (payload.v !== 1) throw new LicenseError(`unsupported license version: ${String(payload.v)}`);
  if (!payload.licensee || !payload.plan) throw new LicenseError("license payload is incomplete");
  if (payload.expires && Date.parse(payload.expires) < Date.now()) {
    throw new LicenseError(`license expired on ${payload.expires}`);
  }
  return payload;
}

export function readLicense(path: string, publicKeyPem = LICENSE_PUBLIC_KEY): LicensePayload {
  return decodeLicense(JSON.parse(readFileSync(path, "utf8")) as LicenseFile, publicKeyPem);
}

export function requireFeature(payload: LicensePayload, feature: string): void {
  if (!payload.features.includes(feature) && !payload.features.includes("*")) {
    throw new LicenseError(`license does not include the "${feature}" feature`);
  }
}
