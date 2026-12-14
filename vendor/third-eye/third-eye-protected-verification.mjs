import { createHash } from "node:crypto";

export const R5_CONTRACT = "THIRDSERVEREYE-PROTECTED-VERIFICATION-v0.1";
const digest = (value) => createHash("sha256").update(canonical(value)).digest("hex");
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map(k => JSON.stringify(k)+":"+canonical(value[k])).join(",")}}`;
  return JSON.stringify(value);
};
const nonEmpty = (v) => typeof v === "string" && v.trim().length > 0;
const deny = (reason) => Object.freeze({ contract: R5_CONTRACT, decision: "DENY", reason, authority: "NOT_CREATED", admission: "NOT_CREATED", actuation: "NONE", effect: "NOT_ASSERTED" });

/**
 * R5 protected candidate interface.
 * Verifier functions and signature verification are injected at construction;
 * raw result objects are never accepted as proof. A WeakMap brand prevents
 * caller-created/substituted objects inside this process. Cryptographic
 * authenticity still depends on the independently configured verifier.
 */
export function createProtectedVerificationInterface({
  verifiers, verifyAttestation, consumeNonce, clock = () => Date.now(),
  maxLifetimeMs = 30_000, maxClockSkewMs = 5_000
} = {}) {
  if (!verifiers || typeof verifiers !== "object" ||
      typeof verifyAttestation !== "function" || typeof consumeNonce !== "function" ||
      typeof clock !== "function") throw new TypeError("R5_DEPENDENCY_MISSING");

  const brands = new WeakMap();
  const usedTokens = new WeakSet();

  async function invoke({ verifierId, request, nonce } = {}) {
    const verifier = Object.hasOwn(verifiers, verifierId) ? verifiers[verifierId] : undefined;
    if (!nonEmpty(verifierId) || typeof verifier !== "function" ||
        !request || typeof request !== "object" || Array.isArray(request) ||
        !nonEmpty(nonce) || !nonEmpty(request.requestId)) return deny("INVOCATION_CONTEXT_INVALID");

    const requestDigest = digest(request);
    let produced;
    try { produced = await verifier(Object.freeze({ request: structuredClone(request), nonce })); }
    catch { return deny("VERIFIER_INVOCATION_FAILED"); }

    const envelope = produced?.envelope;
    if (!produced || !Object.hasOwn(produced, "evidence") || !envelope ||
        envelope.contract !== R5_CONTRACT || envelope.verifierId !== verifierId ||
        envelope.requestId !== request.requestId || envelope.requestDigest !== requestDigest ||
        envelope.nonce !== nonce || !Number.isSafeInteger(envelope.issuedAt) ||
        !Number.isSafeInteger(envelope.expiresAt) || envelope.expiresAt <= envelope.issuedAt ||
        envelope.expiresAt - envelope.issuedAt > maxLifetimeMs ||
        envelope.issuedAt > clock() + maxClockSkewMs || envelope.expiresAt <= clock() ||
        envelope.evidenceDigest !== digest(produced.evidence) ||
        !nonEmpty(envelope.signature)) return deny("ATTESTATION_ENVELOPE_INVALID");

    let verified;
    try {
      const { signature, ...signedEnvelope } = envelope;
      verified = await verifyAttestation({
        verifierId, envelope: Object.freeze(signedEnvelope),
        signature, evidenceDigest: envelope.evidenceDigest
      });
    } catch { return deny("ATTESTATION_VERIFICATION_FAILED"); }
    if (verified?.valid !== true || verified?.verifierId !== verifierId ||
        verified?.keyId !== envelope.keyId || verified?.trusted !== true) {
      return deny("VERIFIER_SIGNATURE_OR_PROVENANCE_UNTRUSTED");
    }

    let consumed;
    try { consumed = await consumeNonce({ verifierId, requestId: request.requestId, nonce, requestDigest, expiresAt: envelope.expiresAt }); }
    catch { return deny("NONCE_STORE_UNAVAILABLE"); }
    if (consumed !== true) return deny("NONCE_REPLAY_OR_NOT_CONSUMED");

    const token = Object.freeze(Object.create(null));
    brands.set(token, Object.freeze({
      verifierId, requestId: request.requestId, requestDigest, nonce,
      evidence: structuredClone(produced.evidence), evidenceDigest: envelope.evidenceDigest,
      claims: Object.freeze({ ...envelope.claims }), issuedAt: envelope.issuedAt,
      expiresAt: envelope.expiresAt, keyId: envelope.keyId
    }));
    return Object.freeze({ decision: "VERIFICATION_TOKEN_ISSUED", token, authority: "EVIDENCE_ONLY", admission: "NOT_CREATED", actuation: "NONE", effect: "NOT_ASSERTED" });
  }

  function consume({ token, request, expectedVerifierId, now = clock() } = {}) {
    const record = token && typeof token === "object" ? brands.get(token) : undefined;
    if (!record) return deny("TOKEN_FORGED_OR_SUBSTITUTED");
    if (usedTokens.has(token)) return deny("TOKEN_REPLAY");
    if (!request || digest(request) !== record.requestDigest ||
        request.requestId !== record.requestId) return deny("REQUEST_BINDING_MISMATCH");
    if (expectedVerifierId && expectedVerifierId !== record.verifierId) return deny("VERIFIER_ID_MISMATCH");
    if (!Number.isSafeInteger(now) || now < record.issuedAt - maxClockSkewMs || now >= record.expiresAt) return deny("TOKEN_STALE_OR_CLOCK_INVALID");
    const c = record.claims;
    for (const field of ["principalId","grantId","capabilityId","audience","realityId","operation","policyVersion","trustSequence","trustDigest","revocationSequence","revocationHead"]) {
      if (request[field] !== c[field]) return deny(`CLAIM_BINDING_MISMATCH:${field}`);
    }
    if (!Array.isArray(c.scopes) || !Array.isArray(request.scopes) ||
        canonical([...request.scopes].sort()) !== canonical([...c.scopes].sort())) return deny("CLAIM_BINDING_MISMATCH:scopes");
    usedTokens.add(token);
    return Object.freeze({
      contract: R5_CONTRACT, decision: "VERIFIED_EVIDENCE_CONSUMED",
      verifierId: record.verifierId, requestId: record.requestId,
      evidence: record.evidence, evidenceDigest: record.evidenceDigest,
      claims: record.claims, keyId: record.keyId,
      authority: "EVIDENCE_ONLY", admission: "NOT_CREATED", actuation: "NONE", effect: "NOT_ASSERTED"
    });
  }

  return Object.freeze({ invoke, consume });
}
