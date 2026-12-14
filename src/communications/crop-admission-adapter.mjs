import { createHash } from "node:crypto";
import { proveOrder } from "../../packages/crop-order-proof/src/index.mjs";

const required = (value, name) => {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(name + " must be a non-empty string.");
  }
};

const stableStringify = (value) => {
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ":" + stableStringify(value[key])
    ).join(",") + "}";
  }
  return JSON.stringify(value);
};

const digest = (value) =>
  "sha256:" + createHash("sha256").update(value, "utf8").digest("hex");

/**
 * Binds an injected OURSELF authority verifier to CROP's causal-order proof.
 *
 * The authority verifier must independently validate issuer trust, signature,
 * scope, recipients, expiry, nonce freshness, and revocation. CROP only checks
 * the supplied event DAG and explicitly reports INPUT_ASSERTIONS_ONLY.
 */
export function createCommunicationsAdmissionAdapter({
  authorityVerifier,
  causalEventFactory,
  cropVerifier = proveOrder
}) {
  if (!authorityVerifier || typeof authorityVerifier.verify !== "function") {
    throw new TypeError("authorityVerifier.verify is required.");
  }
  if (typeof causalEventFactory !== "function") {
    throw new TypeError("causalEventFactory is required.");
  }
  if (typeof cropVerifier !== "function") {
    throw new TypeError("cropVerifier is required.");
  }

  return async function authorizeIntent(intent) {
    const authority = await authorityVerifier.verify(intent);
    if (!authority || authority.verified !== true) {
      const error = new Error(authority?.reason ?? "AUTHORITY_UNVERIFIED");
      error.status = 403;
      error.code = authority?.reason ?? "AUTHORITY_UNVERIFIED";
      throw error;
    }
    if (authority.intentId !== intent.intentId) {
      throw new Error("AUTHORITY_INTENT_MISMATCH");
    }

    const events = await causalEventFactory({ intent, authority });
    if (!Array.isArray(events) || events.length === 0) {
      throw new Error("CROP_EVENTS_REQUIRED");
    }
    const proof = cropVerifier(events);
    if (
      proof?.result !== "ORDER_PROVEN" ||
      proof?.authority_and_evidence !== "INPUT_ASSERTIONS_ONLY" ||
      !Number.isInteger(proof.event_count) ||
      proof.event_count < 1
    ) {
      throw new Error("CROP_UNPROVEN");
    }

    const cropProofDigest = digest(stableStringify(proof));
    return {
      ...authority,
      cropProof: proof,
      cropProofDigest,
      cropProofRef: "CROP:0.1:" + cropProofDigest
    };
  };
}
