import assert from "node:assert/strict";
import fs from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const schema = JSON.parse(fs.readFileSync(
  new URL("../schemas/communications-matter-model.v0.1.schema.json", import.meta.url),
  "utf8"
));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);
const issuerSchema = JSON.parse(fs.readFileSync(
  new URL("../schemas/osos-communications-admission-issuer-result.v0.1.schema.json", import.meta.url),
  "utf8"
));
const validateIssuer = ajv.compile(issuerSchema);
const issuerResult = {
  decision: "ALLOW",
  intentId: "00000000-0000-4000-8000-000000000002",
  issuerPrincipalId: "00000000-0000-4000-8000-000000000001",
  authorityReceiptRef: "osos-receipt:test",
  scope: ["SEND_MESSAGE", "LOCAL_ONLY"],
  recipientPrincipalIds: ["00000000-0000-4000-8000-000000000003"],
  issuedAt: "2026-12-14T00:00:00Z",
  expiresAt: "2026-12-14T00:05:00Z",
  nonce: "test-nonce",
  decisionDigest: "sha256:" + "c".repeat(64),
  signatureRef: "signature:test",
  contextBinding: {
    requestId: "00000000-0000-4000-8000-000000000002",
    principalId: "00000000-0000-4000-8000-000000000001",
    grantId: "grant:test",
    capabilityId: "capability:send-message",
    audience: "ourself-native-communications",
    realityId: "OURSELF",
    operation: "SEND_MESSAGE",
    scopes: ["SEND_MESSAGE", "LOCAL_ONLY"],
    policyVersion: "policy-3",
    trustSequence: 8,
    trustDigest: "a".repeat(64),
    revocationSequence: 7,
    revocationHead: "b".repeat(64)
  },
  verification: {
    verified: true,
    signatureValid: true,
    issuerTrusted: true,
    revocationChecked: true,
    scopeMatched: true,
    nonceFresh: true
  }
};
assert.equal(validateIssuer(issuerResult), true, "valid OSOS issuer result: " + JSON.stringify(validateIssuer.errors));
const invalidIssuerResults = [
  { ...issuerResult, verification: { ...issuerResult.verification, signatureValid: false } },
  { ...issuerResult, scope: ["SEND_MESSAGE"] },
  { ...issuerResult, contextBinding: { ...issuerResult.contextBinding, operation: "FOREIGN_SEND" } },
  { ...issuerResult, decision: "DENY" }
];
for (const candidate of invalidIssuerResults) {
  assert.equal(validateIssuer(candidate), false, "invalid OSOS issuer result unexpectedly passed");
}

const timestamp = "2026-12-14T00:00:00Z";

const valid = {
  Principal: {
    type: "Principal", principal_id: "p1", kind: "PERSON", status: "ACTIVE",
    authority_domain: "OURSELF", created_at: timestamp
  },
  Address: {
    type: "Address", address_id: "a1", owner_principal_id: "p1",
    address_type: "PRINCIPAL", namespace: "OURSELF", value: "ourself:p1",
    scope: "PRIVATE", status: "ACTIVE"
  },
  Endpoint: {
    type: "Endpoint", endpoint_id: "e1", principal_id: "p1",
    endpoint_kind: "CLIENT", capabilities: ["TEXT"], status: "AVAILABLE"
  },
  Conversation: {
    type: "Conversation", conversation_id: "c1", created_by_principal_id: "p1",
    participant_principal_ids: ["p1"], membership_version: 1, policy_ref: "policy:1",
    status: "OPEN", created_at: timestamp
  },
  Message: {
    type: "Message", message_id: "m1", conversation_id: "c1",
    sender_principal_id: "p1", recipient_principal_ids: ["p2"], created_at: timestamp,
    payload: { content_type: "text/plain", content_digest: "sha256:1", byte_length: 1, inline_text: "x" },
    policy_ref: "policy:1", membership_version: 1, immutability: true
  },
  Session: {
    type: "Session", session_id: "s1", initiator_principal_id: "p1",
    participant_principal_ids: ["p1", "p2"], media_types: ["AUDIO"],
    status: "PROPOSED", created_at: timestamp, expires_at: "2026-12-14T00:05:00Z"
  },
  Route: {
    type: "Route", route_id: "r1", destination_address_id: "a1",
    transport_class: "LOCAL_NODE", capabilities: ["TEXT"], availability: "AVAILABLE"
  },
  Adapter: {
    type: "Adapter", adapter_id: "ad1", adapter_class: "NATIVE_NODE",
    protocol: "ourself", protocol_version: "0.1", capabilities: ["TEXT"],
    lifecycle: "PROPOSED", external_effect_scope: "NONE"
  },
  Intent: {
    type: "Intent", intent_id: "i1", actor_principal_id: "p1",
    action: "SEND_MESSAGE", conversation_id: "c1", target_address_ids: ["a1"],
    payload_ref: "payload:1", requested_effect: "LOCAL_ONLY",
    idempotency_key: "k1", created_at: timestamp, status: "DRAFTED"
  },
  Admission: {
    type: "Admission", admission_id: "adm1", intent_id: "i1", decision: "ALLOW",
    issuer_principal_id: "p1", authority_receipt_ref: "authority:1",
    scope: ["SEND_MESSAGE"], issued_at: timestamp, expires_at: "2026-12-14T00:05:00Z",
    nonce: "n1", decision_digest: "sha256:1", signature_ref: "sig:1", crop_proof_ref: "CROP:0.1:sha256:proof", crop_proof_digest: "sha256:proof", crop_proof: { algorithm: "CROP", version: "0.1", result: "ORDER_PROVEN", ordered_event_ids: ["event:1"], concurrent_pairs: [], event_count: 1, authority_and_evidence: "INPUT_ASSERTIONS_ONLY" }
  },
  Attempt: {
    type: "Attempt", attempt_id: "at1", intent_id: "i1", admission_id: "adm1",
    route_id: "r1", ordinal: 1, idempotency_key: "k1", status: "CREATED",
    started_at: timestamp
  },
  Receipt: {
    type: "Receipt", receipt_id: "rec1", attempt_id: "at1",
    observation_source: "LOCAL_RUNTIME", observation_type: "QUEUED",
    observed_at: timestamp, authenticity: "UNVERIFIED"
  },
  Recontact: {
    type: "Recontact", recontact_id: "rc1", subject_type: "INTENT",
    subject_id: "i1", receipt_ids: [], reason: "MISSING_RECEIPT",
    status: "OPEN", opened_at: timestamp
  }
};

for (const [name, value] of Object.entries(valid)) {
  assert.equal(validate(value), true, `valid ${name}: ${JSON.stringify(validate.errors)}`);
}

const invalid = [
  ["external address without binding", { ...valid.Address, namespace: "EXTERNAL" }],
  ["foreign route without adapter", { ...valid.Route, transport_class: "FOREIGN_ADAPTER" }],
  ["message with two payload sources", {
    ...valid.Message,
    payload: { ...valid.Message.payload, content_ref: "payload:1" }
  }],
  ["send intent without target and payload", {
    ...valid.Intent, target_address_ids: [], payload_ref: undefined
  }],
  ["local route with foreign adapter", {
    ...valid.Route, adapter_id: "adapter:unexpected"
  }],
  ["duplicate message recipients", {
    ...valid.Message, recipient_principal_ids: ["p2", "p2"]
  }]
];

for (const [name, value] of invalid) {
  assert.equal(validate(value), false, `invalid case unexpectedly passed: ${name}`);
}

console.log(JSON.stringify({
  schema: "JSON Schema 2020-12",
  valid_definitions: Object.keys(valid).length,
  invalid_constraints_rejected: invalid.length,
  osos_issuer_result_valid: true,
  osos_issuer_invalid_constraints_rejected: invalidIssuerResults.length,
  result: "PASSED"
}, null, 2));
