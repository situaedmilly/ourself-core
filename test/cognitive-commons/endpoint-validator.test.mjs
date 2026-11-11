import test from "node:test";
import assert from "node:assert/strict";
import { validateCognitiveEndpoint } from "../../src/cognitive-commons/endpoint-validator.mjs";

const base = {
  endpoint_id: "urn:ourself:endpoint:spyglitch.reef-frequency:v1",
  endpoint_key: "spyglitch.reef-frequency",
  reality_id: "SPYGLITCH",
  primary_cognition: "TEMPORAL",
  secondary_capabilities: ["PERCEPTION", "INQUIRY"],
  jurisdiction_id: "MARKET_RESEARCH",
  identity_status: "PROPOSED",
  status_assertion: { claim_level: "DECLARED", evidence_refs: [] },
  transition_history: []
};

const trustedServices = {
  verifyWitness: () => ({ verified: true, independent: true, custodyVerified: true }),
  verifyReceipt: () => ({ verified: true, immutable: true }),
  verifyAuthority: () => ({ authorized: true, independent: true }),
  verifyDispute: () => ({ disposition: "RESOLVED" })
};

test("declared endpoint remains a non-verified structural claim", () => {
  assert.deepEqual(validateCognitiveEndpoint(base), { status: "ACCEPTED", errors: [], unresolved: [] });
});

test("self-witness is rejected", () => {
  const record = { ...base, status_assertion: {
    claim_level: "VERIFIED",
    evidence_refs: ["evidence:1"],
    witness_endpoint_id: base.endpoint_id,
    witness_receipt_ref: "receipt:w1"
  }};
  assert.equal(validateCognitiveEndpoint(record).status, "REJECTED");
  assert.ok(validateCognitiveEndpoint(record).errors.some(x => x.code === "WITNESS_NOT_INDEPENDENT"));
});

test("verified claim without a witness verifier remains unverified", () => {
  const record = { ...base, status_assertion: {
    claim_level: "VERIFIED",
    evidence_refs: ["evidence:1"],
    witness_endpoint_id: "urn:ourself:endpoint:core.witness:v1",
    witness_receipt_ref: "receipt:w1"
  }};
  assert.equal(validateCognitiveEndpoint(record).status, "UNVERIFIED");
});

test("witness resolver must establish independence and custody", () => {
  const record = { ...base, status_assertion: {
    claim_level: "VERIFIED",
    evidence_refs: ["evidence:1"],
    witness_endpoint_id: "urn:ourself:endpoint:core.witness:v1",
    witness_receipt_ref: "receipt:w1"
  }};
  assert.equal(validateCognitiveEndpoint(record, {
    ...trustedServices,
    verifyWitness: () => ({ verified: true, independent: false, custodyVerified: true })
  }).status, "REJECTED");
});

test("admitted endpoint cannot authorize itself", () => {
  const record = {
    ...base,
    identity_status: "ADMITTED",
    identity_verification_receipt: "receipt:identity",
    admission_receipt: "receipt:admission",
    status_assertion: {
      claim_level: "ADMITTED",
      evidence_refs: ["evidence:1"],
      witness_endpoint_id: "urn:ourself:endpoint:core.witness:v1",
      witness_receipt_ref: "receipt:witness",
      adjudication_ref: "dispute:1"
    },
    transition_history: [
      { from_status: null, to_status: "PROPOSED", authority: "FOUNDER", evidence_refs: ["e1"], occurred_at: "2026-11-11T14:00:00Z", receipt_id: "r1" },
      { from_status: "PROPOSED", to_status: "ADMITTED", authority: base.endpoint_id, evidence_refs: ["e2"], occurred_at: "2026-11-11T14:01:00Z", receipt_id: "r2" }
    ]
  };
  const result = validateCognitiveEndpoint(record, trustedServices);
  assert.equal(result.status, "REJECTED");
  assert.ok(result.errors.some(x => x.code === "SELF_AUTHORIZATION_FORBIDDEN"));
});

test("admitted endpoint requires resolvers for authority, witness, receipts and dispute", () => {
  const record = {
    ...base,
    identity_status: "ADMITTED",
    identity_verification_receipt: "receipt:identity",
    admission_receipt: "receipt:admission",
    status_assertion: {
      claim_level: "ADMITTED",
      evidence_refs: ["evidence:1"],
      witness_endpoint_id: "urn:ourself:endpoint:core.witness:v1",
      witness_receipt_ref: "receipt:witness",
      adjudication_ref: "dispute:1"
    },
    transition_history: [
      { from_status: null, to_status: "PROPOSED", authority: "FOUNDER", evidence_refs: ["e1"], occurred_at: "2026-11-11T14:00:00Z", receipt_id: "r1" },
      { from_status: "PROPOSED", to_status: "ADMITTED", authority: "OURSELF_CORE_AUTHORITY", evidence_refs: ["e2"], occurred_at: "2026-11-11T14:01:00Z", receipt_id: "r2" }
    ]
  };
  assert.equal(validateCognitiveEndpoint(record).status, "UNVERIFIED");
});

test("admitted endpoint passes only when independent resolvers verify every boundary", () => {
  const record = {
    ...base,
    identity_status: "ADMITTED",
    identity_verification_receipt: "receipt:identity",
    admission_receipt: "receipt:admission",
    status_assertion: {
      claim_level: "ADMITTED",
      evidence_refs: ["evidence:1"],
      witness_endpoint_id: "urn:ourself:endpoint:core.witness:v1",
      witness_receipt_ref: "receipt:witness",
      adjudication_ref: "dispute:1"
    },
    transition_history: [
      { from_status: null, to_status: "PROPOSED", authority: "FOUNDER", evidence_refs: ["e1"], occurred_at: "2026-11-11T14:00:00Z", receipt_id: "r1" },
      { from_status: "PROPOSED", to_status: "ADMITTED", authority: "OURSELF_CORE_AUTHORITY", evidence_refs: ["e2"], occurred_at: "2026-11-11T14:01:00Z", receipt_id: "r2" }
    ]
  };
  assert.deepEqual(validateCognitiveEndpoint(record, trustedServices), { status: "ACCEPTED", errors: [], unresolved: [] });
});

test("discontinuous transition history is rejected", () => {
  const record = {
    ...base,
    identity_status: "ADMITTED",
    identity_verification_receipt: "receipt:identity",
    admission_receipt: "receipt:admission",
    status_assertion: {
      claim_level: "ADMITTED",
      evidence_refs: ["evidence:1"],
      witness_endpoint_id: "urn:ourself:endpoint:core.witness:v1",
      witness_receipt_ref: "receipt:witness",
      adjudication_ref: "dispute:1"
    },
    transition_history: [
      { from_status: null, to_status: "PROPOSED", authority: "FOUNDER", evidence_refs: ["e1"], occurred_at: "2026-11-11T14:00:00Z", receipt_id: "r1" },
      { from_status: "DISCOVERED", to_status: "ADMITTED", authority: "OURSELF_CORE_AUTHORITY", evidence_refs: ["e2"], occurred_at: "2026-11-11T14:01:00Z", receipt_id: "r2" }
    ]
  };
  const result = validateCognitiveEndpoint(record, trustedServices);
  assert.ok(result.errors.some(x => x.code === "TRANSITION_CHAIN_DISCONTINUITY"));
});
