import { createHash } from "node:crypto";

function normalize(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("NON_FINITE_JSON_NUMBER");
    return value;
  }
  if (Array.isArray(value)) return value.map(normalize);
  if (typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError("NON_JSON_VALUE");
  }
  const result = Object.create(null);
  for (const key of Object.keys(value).sort()) {
    result[key] = normalize(value[key]);
  }
  return result;
}

export function canonicalJson(value) {
  return Buffer.from(JSON.stringify(normalize(value)), "utf8");
}

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function digestJson(value) {
  return sha256(canonicalJson(value));
}

export function withoutSignature(envelope) {
  const { signature, ...unsigned } = envelope;
  if (typeof signature !== "string") throw new TypeError("SIGNATURE_REQUIRED");
  return unsigned;
}