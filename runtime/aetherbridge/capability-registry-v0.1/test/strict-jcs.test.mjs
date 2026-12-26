import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import canonicalize from "canonicalize";
import {
  SIGNING_DOMAINS,
  StrictJcsError,
  buildDomainSeparatedSigningBytes,
  canonicalizeSignedContract,
  computeCanonicalRequestDigest, 
  parseStrictJsonBytes,
  resolveCapabilityFromRegistry,
  verifyCapabilityRegistrySnapshot,
  verifyCapabilityResolutionAttestation,
  verifyEd25519Contract,
  verifyOsosCapabilityDecision,
  verifyPipePortalPolicyAuthorization
} from "../src/strict-jcs.mjs";

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
const schemaRoot = new URL("./contracts/", import.meta.url);
const loadSchema = name => JSON.parse(readFileSync(new URL(name, schemaRoot), "utf8"));
const validatePolicySchema = ajv.compile(loadSchema("PIPE-PORTAL-INGRESS-POLICY.schema.json"));
const validateRegistrySchema = ajv.compile(loadSchema("CAPABILITY-REGISTRY-SNAPSHOT.schema.json"));
const validateOsosDecisionSchema = ajv.compile(loadSchema("OSOS-CAPABILITY-DECISION.schema.json"));
const validateExecutionRequestSchema = ajv.compile(loadSchema("CAPABILITY-EXECUTION-REQUEST.schema.json"));
const validateResolutionAttestationSchema = ajv.compile(loadSchema("CAPABILITY-RESOLUTION-ATTESTATION.schema.json"));

function expectCode(fn, code) {
  assert.throws(fn, error => error instanceof StrictJcsError && error.code === code);
}


function makeSignedPortalPolicy(signingDomain = SIGNING_DOMAINS.PIPE_PORTAL_POLICY_AUTHORIZATION) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const policy = {
    policy_version: "0.1.0",
    policy_id: "PIPE-PORTAL-POLICY-TEST-001",
    status: "ACTIVE",
    audiences: ["ourself-pipe-portal"],
    trusted_workload_issuers: [{
      issuer_ref: "WORKLOAD-ISSUER-TEST",
      trust_anchor_ref: "TRUST-ANCHOR-TEST",
      allowed_algorithms: ["EdDSA"]
    }],
    revocation: {
      source_ref: "REVOCATION-SOURCE-TEST",
      max_staleness_seconds: 60,
      fail_closed: true
    },
    proof_of_possession: {
      required: true,
      allowed_algorithms: ["EdDSA"],
      max_clock_skew_seconds: 30
    },
    replay_protection: {
      nonce_store_ref: "NONCE-STORE-TEST",
      idempotency_store_ref: "IDEMPOTENCY-STORE-TEST",
      nonce_ttl_seconds: 120,
      fail_closed: true
    },
    admission: {
      authority_ref: "OSOS/GATESELFWAY",
      decision_schema_ref: "OSOS-DECISION-SCHEMA",
      signature_verification_ref: "OSOS-DECISION-VERIFIER",
      decision_max_age_seconds: 60,
      fail_closed_when_required: true
    },
    capability_registry: {
      registry_ref: "CAPABILITY-REGISTRY-TEST",
      version_pinning_required: true,
      arbitrary_target_urls_allowed: false
    },
    payload_validation: {
      schema_registry_ref: "PAYLOAD-SCHEMA-REGISTRY",
      unknown_fields: "REJECT",
      max_payload_bytes: 4096
    },
    rate_limits: {
      policy_ref: "RATE-LIMIT-POLICY",
      per_identity_enforced: true
    },
    audit: {
      append_only_sink_ref: "AUDIT-SINK-TEST",
      denials_recorded: true,
      secret_redaction: true
    },
    failure_mode: "FAIL_CLOSED",
    policy_authorization: {
      authorizing_decision_ref: "OSOS-POLICY-DECISION-001",
      authorized_by: "OSOS",
      authorized_at: "2026-12-25T00:00:00Z",
      policy_digest: "",
      signature: {
        algorithm: "EdDSA",
        key_id: "PORTAL-POLICY-KEY-001",
        value: ""
      }
    }
  };

  const unsignedPolicy = { ...policy };
  delete unsignedPolicy.policy_authorization;
  const policyDigest = "sha256:" + createHash("sha256")
    .update(canonicalize(unsignedPolicy), "utf8")
    .digest("hex");
  policy.policy_authorization.policy_digest = policyDigest;

  const projection = {
    policy_id: policy.policy_id,
    policy_digest: policyDigest,
    authorizing_decision_ref: policy.policy_authorization.authorizing_decision_ref,
    authorized_by: policy.policy_authorization.authorized_by,
    authorized_at: policy.policy_authorization.authorized_at
  };
  policy.policy_authorization.signature.value = sign(
    null,
    buildDomainSeparatedSigningBytes(signingDomain, canonicalize(projection)),
    privateKey
  ).toString("base64");

  return { policy, publicKey, privateKey, policyDigest };
}

function makeRegistryEntry(overrides = {}) {
  const entry = {
    record_id: "registry-record-001",
    reality_id: "REALITY-REFERENCE-001",
    node_id: "NODE-REFERENCE-001",
    capability_id: "reference.read",
    capability_version: "1.0.0",
    status: "ACTIVE",
    endpoint_ref: "urn:ourself:endpoint:node-reference-read",
    target_contract_ref: "urn:ourself:contract:node-reference",
    runtime_identity_ref: "urn:ourself:identity:node-reference",
    payload_schema_ref: "urn:ourself:schema:reference-read-v1",
    allowed_scopes: ["read", "metadata.read"],
    admission_required: true,
    owner_id: "REFERENCE-OWNER",
    valid_from: "2026-12-25T00:00:00Z",
    valid_until: "2026-12-31T00:00:00Z",
    source_provenance: {
      source_repository: "example/reference",
      source_ref: "main",
      artifact_digest: "a".repeat(64),
      verified_at: "2026-12-25T10:00:00Z",
      verifier_ref: "REFERENCE-VERIFIER"
    },
    record_digest: ""
  };
  Object.assign(entry, overrides);
  const unsigned = { ...entry };
  delete unsigned.record_digest;
  entry.record_digest = createHash("sha256").update(canonicalize(unsigned), "utf8").digest("hex");
  if (Object.hasOwn(overrides, "record_digest")) entry.record_digest = overrides.record_digest;
  return entry;
}

function refreshRegistryRecordDigest(entry) {
  const unsigned = { ...entry };
  delete unsigned.record_digest;
  entry.record_digest = createHash("sha256").update(canonicalize(unsigned), "utf8").digest("hex");
  return entry;
}

function makeSignedRegistrySnapshot({
  revision = 1,
  registryId = "OURSELF-REFERENCE-CAPABILITY-REGISTRY",
  issuerKeyId = "REFERENCE-REGISTRY-KEY",
  issuedAt = "2026-12-25T11:00:00Z",
  expiresAt = "2026-12-25T13:00:00Z",
  entries = [makeRegistryEntry()]
} = {}) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const unsigned = {
    schema_version: "0.1.0",
    registry_id: registryId,
    revision,
    issued_at: issuedAt,
    expires_at: expiresAt,
    issuer: {
      authority_id: "OURSELF_CAPABILITY_REGISTRY",
      key_id: issuerKeyId
    },
    entries
  };
  const signature = sign(null, buildDomainSeparatedSigningBytes(
    SIGNING_DOMAINS.CAPABILITY_REGISTRY_SNAPSHOT,
    canonicalize(unsigned)
  ), privateKey).toString("base64");
  const snapshot = { ...unsigned, signature: { algorithm: "EdDSA", value: signature } };
  return { snapshot, publicKey, privateKey, raw: Buffer.from(JSON.stringify(snapshot)) };
}

function makeSignedOsosDecision({
  decision = "ALLOW",
  issuedAt = "2026-12-25T11:59:30Z",
  expiresAt = "2026-12-25T12:00:30Z",
  scopes = ["read", "metadata.read"],
  subjectId = "WORKLOAD-REFERENCE-001",
  subjectIssuer = "WORKLOAD-ISSUER-001",
  realityId = "REALITY-REFERENCE-001",
  nodeId = "NODE-REFERENCE-001",
  capabilityId = "reference.read",
  capabilityVersion = "1.0.0",
  policyDigest = "sha256:" + "a".repeat(64),
  keyId = "OSOS-KEY-001"
} = {}) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const unsigned = {
    decision_version: "0.1.0",
    decision_id: "OSOS-DECISION-REFERENCE-001",
    decision,
    subject: {
      workload_identity_id: subjectId,
      issuer_ref: subjectIssuer
    },
    target: {
      reality_id: realityId,
      node_id: nodeId
    },
    capability: {
      capability_id: capabilityId,
      version: capabilityVersion
    },
    scopes,
    policy_digest: policyDigest,
    issued_at: issuedAt,
    expires_at: expiresAt,
    issuer: {
      authority_id: "OSOS",
      key_id: keyId
    },
    ...(decision === "DENY" ? { denial_reason: "TEST_DENIAL" } : { denial_reason: null })
  };
  const signature = sign(null, buildDomainSeparatedSigningBytes(
    SIGNING_DOMAINS.OSOS_CAPABILITY_DECISION,
    canonicalize(unsigned)
  ), privateKey).toString("base64");
  const envelope = { ...unsigned, signature: { algorithm: "EdDSA", value: signature } };
  return { envelope, publicKey, privateKey, raw: Buffer.from(JSON.stringify(envelope)) };
}

function verifyTestOsosDecision(sample, overrides = {}) {
  return verifyOsosCapabilityDecision(sample.raw, {
    publicKey: sample.publicKey,
    expectedKeyId: "OSOS-KEY-001",
    validateSchema: validateOsosDecisionSchema,
    expectedSubject: {
      workloadIdentityId: "WORKLOAD-REFERENCE-001",
      issuerRef: "WORKLOAD-ISSUER-001"
    },
    expectedTarget: {
      realityId: "REALITY-REFERENCE-001",
      nodeId: "NODE-REFERENCE-001"
    },
    expectedCapability: {
      capabilityId: "reference.read",
      version: "1.0.0"
    },
    requestedScopes: ["read"],
    expectedPolicyDigest: "sha256:" + "a".repeat(64),
    now: Date.parse("2026-12-25T12:00:00Z"),
    ...overrides
  });
}

function verifyTestRegistry(entryOverrides = {}, snapshotOverrides = {}, verifyNow = Date.parse("2026-12-25T12:00:00Z")) {
  const sample = makeSignedRegistrySnapshot({
    ...snapshotOverrides,
    entries: [makeRegistryEntry(entryOverrides)]
  });
  return verifyCapabilityRegistrySnapshot(sample.raw, {
    expectedRegistryId: "OURSELF-REFERENCE-CAPABILITY-REGISTRY",
    expectedKeyId: "REFERENCE-REGISTRY-KEY",
    minimumRevision: 0,
    publicKey: sample.publicKey,
    validateSchema: validateRegistrySchema,
    now: verifyNow
  });
}

function makeCapabilityRequest(overrides = {}) {
  return {
    subject: {
      workloadIdentityId: "WORKLOAD-REFERENCE-001",
      issuerRef: "WORKLOAD-ISSUER-001"
    },
    realityId: "REALITY-REFERENCE-001",
    nodeId: "NODE-REFERENCE-001",
    capabilityId: "reference.read",
    capabilityVersion: "1.0.0",
    requestedScopes: ["read"],
    policyDigest: "sha256:" + "a".repeat(64),
    ...overrides
  };
}

function makeExecutionRequest({ admissionRequired = true } = {}) {
  const request = {
    contract_version: "0.1.0",
    request_id: "11111111-1111-4111-8111-111111111111",
    idempotency_key: "idem-key-1234567890",
    caller: {
      workload_identity_id: "WORKLOAD-REFERENCE-001",
      issuer_ref: "WORKLOAD-ISSUER-001",
      credential_ref: "CREDENTIAL-REFERENCE-001"
    },
    audience: "ourself-pipe-portal",
    target: {
      reality_id: "REALITY-REFERENCE-001",
      node_id: "NODE-REFERENCE-001"
    },
    capability: {
      capability_id: "reference.read",
      version: "1.0.0"
    },
    action_scopes: ["read"],
    payload: { resource_ref: "urn:ourself:resource:reference" },
    issued_at: "2026-12-25T11:59:30Z",
    expires_at: "2026-12-25T12:00:30Z",
    nonce: "nonce-12345678901234567890",
    correlation_id: "22222222-2222-4222-8222-222222222222",
    admission_decision_ref: admissionRequired ? "OSOS-DECISION-REFERENCE-001" : null,
    proof_of_possession: {
      algorithm: "EdDSA",
      key_id: "CALLER-KEY-001",
      signature: Buffer.alloc(64).toString("base64")
    }
  };
  return { request, raw: Buffer.from(JSON.stringify(request)) };
}

function makeResolutionContext({ admissionRequired = true } = {}) {
  const verifiedRegistry = verifyTestRegistry({ admission_required: admissionRequired });
  const executionRequest = makeExecutionRequest({ admissionRequired });
  const verifiedDecision = admissionRequired
    ? verifyTestOsosDecision(makeSignedOsosDecision())
    : null;
  const request = executionRequest.request;
  const verifiedResolution = resolveCapabilityFromRegistry({
    verifiedRegistry,
    request: {
      subject: {
        workloadIdentityId: request.caller.workload_identity_id,
        issuerRef: request.caller.issuer_ref
      },
      realityId: request.target.reality_id,
      nodeId: request.target.node_id,
      capabilityId: request.capability.capability_id,
      capabilityVersion: request.capability.version,
      requestedScopes: request.action_scopes,
      policyDigest: admissionRequired ? "sha256:" + "a".repeat(64) : null
    },
    verifiedDecision,
    now: Date.parse("2026-12-25T12:00:00Z")
  });
  return {
    verifiedRegistry,
    verifiedDecision,
    verifiedResolution,
    request: executionRequest.request,
    requestRaw: executionRequest.raw,
    expectedTargetBinding: {
      audience: request.audience,
      tlsIdentityRef: "TLS-IDENTITY-REFERENCE-001"
    }
  };
}

function makeSignedResolutionAttestation(context, {
  resolvedAt = "2026-12-25T12:00:00Z",
  expiresAt = "2026-12-25T12:00:20Z",
  signingDomain = SIGNING_DOMAINS.CAPABILITY_RESOLUTION_ATTESTATION,
  mutate
} = {}) {
  const requestDigest = computeCanonicalRequestDigest(context.requestRaw, {
    validateSchema: validateExecutionRequestSchema
  }).requestDigest;
  const resolution = context.verifiedResolution;
  const attestation = {
    schema_version: "0.1.0",
    attestation_id: "33333333-3333-4333-8333-333333333333",
    request_binding: {
      request_id: context.request.request_id,
      request_digest: requestDigest,
      request_nonce: context.request.nonce,
      caller_identity_id: context.request.caller.workload_identity_id,
      caller_issuer_ref: context.request.caller.issuer_ref
    },
    registry_binding: {
      registry_id: context.verifiedRegistry.registryId,
      revision: context.verifiedRegistry.revision,
      snapshot_digest: context.verifiedRegistry.snapshotDigest,
      record_id: resolution.recordId,
      record_digest: resolution.recordDigest
    },
    target_binding: {
      reality_id: resolution.realityId,
      node_id: resolution.nodeId,
      endpoint_ref: resolution.endpointRef,
      target_contract_ref: resolution.targetContractRef,
      runtime_identity_ref: resolution.runtimeIdentityRef,
      audience: context.expectedTargetBinding.audience,
      tls_identity_ref: context.expectedTargetBinding.tlsIdentityRef
    },
    capability_binding: {
      capability_id: resolution.capabilityId,
      version: resolution.capabilityVersion,
      payload_schema_ref: resolution.payloadSchemaRef,
      requested_scopes: [...resolution.requestedScopes],
      allowed_scopes: [...resolution.allowedScopes],
      admission_required: resolution.admissionRequired,
      admission_decision_ref: resolution.ososDecisionId
    },
    validity: {
      resolved_at: resolvedAt,
      expires_at: expiresAt
    },
    verifier: {
      identity_ref: "RESOLVER-IDENTITY-001",
      key_id: "RESOLVER-KEY-001",
      algorithm: "EdDSA"
    },
    signature: {
      encoding: "base64",
      value: ""
    }
  };
  if (typeof mutate === "function") mutate(attestation);
  const unsigned = { ...attestation };
  delete unsigned.signature;
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  attestation.signature.value = sign(null, buildDomainSeparatedSigningBytes(
    signingDomain,
    canonicalize(unsigned)
  ), privateKey).toString("base64");
  return {
    attestation,
    publicKey,
    privateKey,
    raw: Buffer.from(JSON.stringify(attestation)),
    requestDigest
  };
}

function verifyTestResolutionAttestation(context, sample, overrides = {}) {
  return verifyCapabilityResolutionAttestation(sample.raw, {
    requestRawBytes: context.requestRaw,
    validateAttestationSchema: validateResolutionAttestationSchema,
    validateRequestSchema: validateExecutionRequestSchema,
    verifiedRegistry: context.verifiedRegistry,
    verifiedResolution: context.verifiedResolution,
    verifiedDecision: context.verifiedDecision,
    expectedTargetBinding: context.expectedTargetBinding,
    expectedResolverIdentityRef: "RESOLVER-IDENTITY-001",
    expectedKeyId: "RESOLVER-KEY-001",
    publicKey: sample.publicKey,
    now: Date.parse("2026-12-25T12:00:00Z"),
    ...overrides
  });
}

test("JCS sorts object keys recursively and canonicalizes negative zero", () => {
  const parsed = parseStrictJsonBytes(Buffer.from('{"z":{"b":2,"a":1},"a":-0}', "utf8"));
  assert.equal(parsed.canonical, '{"a":0,"z":{"a":1,"b":2}}');
});

test("matches the RFC 8785 number serialization example", () => {
  const input = '{"numbers":[333333333.33333329,1E30,4.50,2e-3,0.000000000000000000000000001]}';
  const expected = '{"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27]}';
  assert.equal(parseStrictJsonBytes(Buffer.from(input, "utf8")).canonical, expected);
});

test("uses RFC 8785 UTF-16 code-unit ordering for Unicode property names", () => {
  const source = JSON.stringify({
    "€": "Euro Sign",
    "\r": "Carriage Return",
    "דּ": "Hebrew Letter Dalet With Dagesh",
    "1": "One",
    "😀": "Emoji: Grinning Face",
    "\u0080": "Control",
    "ö": "Latin Small Letter O With Diaeresis"
  });
  const expected = '{"\\r":"Carriage Return","1":"One","\u0080":"Control","ö":"Latin Small Letter O With Diaeresis","€":"Euro Sign","😀":"Emoji: Grinning Face","דּ":"Hebrew Letter Dalet With Dagesh"}';
  assert.equal(parseStrictJsonBytes(Buffer.from(source, "utf8")).canonical, expected);
});

test("preserves the ordinary toJSON property while canonicalizing", () => {
  const parsed = parseStrictJsonBytes(Buffer.from('{"z":1,"toJSON":"data","a":2}'));
  assert.equal(parsed.canonical, '{"a":2,"toJSON":"data","z":1}');
  assert.throws(() => { parsed.value.z = 9; }, TypeError);
});

test("rejects a UTF-8 byte order mark", () => {
  const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{"x":1}')]);
  expectCode(() => parseStrictJsonBytes(bytes), "UTF8_BOM_NOT_ALLOWED");
});

test("rejects duplicate keys at the root", () => {
  expectCode(() => parseStrictJsonBytes(Buffer.from('{"role":"reader","role":"admin"}')), "DUPLICATE_JSON_MEMBER");
});

test("rejects duplicate keys in nested objects", () => {
  expectCode(() => parseStrictJsonBytes(Buffer.from('{"outer":{"x":1,"x":2}}')), "DUPLICATE_JSON_MEMBER");
});

test("rejects escaped duplicate keys after decoding", () => {
  const escapedA = String.fromCharCode(92) + "u0061";
  const raw = '{"a":1,"' + escapedA + '":2}';
  expectCode(() => parseStrictJsonBytes(Buffer.from(raw)), "DUPLICATE_JSON_MEMBER");
});

test("rejects invalid UTF-8", () => {
  expectCode(() => parseStrictJsonBytes(Buffer.from([0x7b, 0x22, 0x78, 0x22, 0x3a, 0xff, 0x7d])), "INVALID_UTF8");
});

test("rejects comments and trailing commas under strict JSON mode", () => {
  expectCode(() => parseStrictJsonBytes(Buffer.from('{"x":1,}')), "INVALID_JSON");
  expectCode(() => parseStrictJsonBytes(Buffer.from('{/* comment */"x":1}')), "INVALID_JSON");
});

test("rejects unpaired Unicode surrogates", () => {
  const loneSurrogate = String.fromCharCode(92) + "ud800";
  const raw = '{"x":"' + loneSurrogate + '"}';
  expectCode(() => parseStrictJsonBytes(Buffer.from(raw)), "INVALID_UNICODE_SURROGATE");
});

test("rejects non-finite numeric values", () => {
  expectCode(() => parseStrictJsonBytes(Buffer.from('{"x":1e400}')), "NON_FINITE_JSON_NUMBER");
});

test("enforces a bounded raw-input size", () => {
  expectCode(() => parseStrictJsonBytes(Buffer.from('{"x":"12345"}'), { maxBytes: 4 }), "RAW_JSON_INPUT_TOO_LARGE");
});

test("enforces maximum nesting depth and parser node count", () => {
  expectCode(() => parseStrictJsonBytes(Buffer.from('[[[[0]]]]'), { maxDepth: 2 }), "JSON_NESTING_LIMIT_EXCEEDED");
  expectCode(() => parseStrictJsonBytes(Buffer.from('[1,2,3]'), { maxNodes: 3 }), "JSON_NODE_LIMIT_EXCEEDED");
});

test("requires an explicit signature member for signed contracts", () => {
  expectCode(() => canonicalizeSignedContract(Buffer.from('{"payload":true}')), "SIGNED_CONTRACT_SIGNATURE_MEMBER_MISSING");
});

test("verifies a domain-separated Ed25519 contract using the trusted key supplied by the caller", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const unsigned = { registry_id: "REGISTRY-TEST-001", revision: 1, payload: { b: 2, a: 1 } };
  const canonicalUnsigned = canonicalize(unsigned);
  const signingBytes = buildDomainSeparatedSigningBytes(SIGNING_DOMAINS.CAPABILITY_REGISTRY_SNAPSHOT, canonicalUnsigned);
  const signature = sign(null, signingBytes, privateKey).toString("base64");
  const envelope = { ...unsigned, signature: { algorithm: "EdDSA", value: signature } };
  const result = verifyEd25519Contract(Buffer.from(JSON.stringify(envelope)), {
    domain: SIGNING_DOMAINS.CAPABILITY_REGISTRY_SNAPSHOT,
    publicKey
  });
  assert.equal(result.verified, true);
  assert.equal(result.canonicalObject.registry_id, unsigned.registry_id);
});

test("verifies a registry snapshot-shaped EdDSA envelope", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const unsigned = {
    schema_version: "0.1.0",
    registry_id: "OURSELF-TEST-REGISTRY",
    revision: 1,
    issued_at: "2026-12-25T00:00:00Z",
    expires_at: "2026-12-26T00:00:00Z",
    issuer: { authority_id: "OURSELF_CAPABILITY_REGISTRY", key_id: "TEST-REGISTRY-KEY" },
    entries: [{ record_id: "record-001", record_digest: "a".repeat(64) }]
  };
  const signature = sign(null, buildDomainSeparatedSigningBytes(
    SIGNING_DOMAINS.CAPABILITY_REGISTRY_SNAPSHOT, canonicalize(unsigned)
  ), privateKey).toString("base64");
  const envelope = { ...unsigned, signature: { algorithm: "EdDSA", value: signature } };
  const result = verifyEd25519Contract(Buffer.from(JSON.stringify(envelope)), {
    domain: SIGNING_DOMAINS.CAPABILITY_REGISTRY_SNAPSHOT, publicKey
  });
  assert.equal(result.verified, true);
  assert.equal(result.canonicalObject.registry_id, "OURSELF-TEST-REGISTRY");
});

test("verifies a resolver-attestation-shaped EdDSA envelope", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const unsigned = {
    attestation_id: "11111111-1111-4111-8111-111111111111",
    verifier: { identity_ref: "TEST-RESOLVER", key_id: "TEST-RESOLVER-KEY", algorithm: "EdDSA" },
    payload: { request_id: "22222222-2222-4222-8222-222222222222" }
  };
  const signature = sign(null, buildDomainSeparatedSigningBytes(
    SIGNING_DOMAINS.CAPABILITY_RESOLUTION_ATTESTATION, canonicalize(unsigned)
  ), privateKey).toString("base64");
  const envelope = { ...unsigned, signature: { encoding: "base64", value: signature } };
  const result = verifyEd25519Contract(Buffer.from(JSON.stringify(envelope)), {
    domain: SIGNING_DOMAINS.CAPABILITY_RESOLUTION_ATTESTATION, publicKey
  });
  assert.equal(result.verified, true);
  assert.equal(result.canonicalObject.verifier.identity_ref, "TEST-RESOLVER");
});

test("rejects a mutated payload", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const unsigned = { payload: { value: "original" } };
  const signature = sign(null, buildDomainSeparatedSigningBytes(
    SIGNING_DOMAINS.CAPABILITY_REGISTRY_SNAPSHOT, canonicalize(unsigned)
  ), privateKey).toString("base64");
  const envelope = { ...unsigned, signature: { algorithm: "EdDSA", value: signature } };
  envelope.payload.value = "mutated";
  expectCode(() => verifyEd25519Contract(Buffer.from(JSON.stringify(envelope)), {
    domain: SIGNING_DOMAINS.CAPABILITY_REGISTRY_SNAPSHOT, publicKey
  }), "SIGNATURE_VERIFICATION_FAILED");
});

test("rejects a signature replayed under a different contract domain", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const unsigned = { payload: "same bytes" };
  const signature = sign(null, buildDomainSeparatedSigningBytes(
    SIGNING_DOMAINS.CAPABILITY_REGISTRY_SNAPSHOT, canonicalize(unsigned)
  ), privateKey).toString("base64");
  const envelope = { ...unsigned, signature: { algorithm: "EdDSA", value: signature } };
  expectCode(() => verifyEd25519Contract(Buffer.from(JSON.stringify(envelope)), {
    domain: SIGNING_DOMAINS.CAPABILITY_RESOLUTION_ATTESTATION, publicKey
  }), "SIGNATURE_VERIFICATION_FAILED");
});

test("rejects algorithm substitution and malformed base64 signatures", () => {
  const { publicKey } = generateKeyPairSync("ed25519");
  const algorithmSwap = { payload: true, signature: { algorithm: "ES256", value: Buffer.alloc(64).toString("base64") } };
  expectCode(() => verifyEd25519Contract(Buffer.from(JSON.stringify(algorithmSwap)), {
    domain: SIGNING_DOMAINS.CAPABILITY_REGISTRY_SNAPSHOT, publicKey
  }), "SIGNATURE_ALGORITHM_UNSUPPORTED");

  const malformed = { payload: true, signature: { algorithm: "EdDSA", value: "not-base64!" } };
  expectCode(() => verifyEd25519Contract(Buffer.from(JSON.stringify(malformed)), {
    domain: SIGNING_DOMAINS.CAPABILITY_REGISTRY_SNAPSHOT, publicKey
  }), "SIGNATURE_BYTES_INVALID");
});

test("verifies a signed capability registry snapshot and every record digest", () => {
  const sample = makeSignedRegistrySnapshot();
  const result = verifyCapabilityRegistrySnapshot(sample.raw, {
    expectedRegistryId: "OURSELF-REFERENCE-CAPABILITY-REGISTRY",
    expectedKeyId: "REFERENCE-REGISTRY-KEY",
    minimumRevision: 0,
    publicKey: sample.publicKey,
    validateSchema: () => true,
    now: Date.parse("2026-12-25T12:00:00Z")
  });
  assert.equal(result.verified, true);
  assert.equal(result.revision, 1);
  assert.equal(result.entries.length, 1);
  assert.match(result.snapshotDigest, /^[a-f0-9]{64}$/);
});

test("requires a trusted schema validator for registry snapshots", () => {
  const sample = makeSignedRegistrySnapshot();
  const base = {
    expectedRegistryId: "OURSELF-REFERENCE-CAPABILITY-REGISTRY",
    expectedKeyId: "REFERENCE-REGISTRY-KEY",
    minimumRevision: 0,
    publicKey: sample.publicKey,
    now: Date.parse("2026-12-25T12:00:00Z")
  };
  expectCode(() => verifyCapabilityRegistrySnapshot(sample.raw, base), "REGISTRY_SCHEMA_VALIDATOR_REQUIRED");
  expectCode(() => verifyCapabilityRegistrySnapshot(sample.raw, { ...base, validateSchema: () => false }), "REGISTRY_SCHEMA_INVALID");
  expectCode(() => verifyCapabilityRegistrySnapshot(sample.raw, { ...base, validateSchema: () => { throw new Error("bad validator"); } }), "REGISTRY_SCHEMA_VALIDATION_ERROR");
});

test("rejects registry revision rollback and same-revision digest conflicts", () => {
  const older = makeSignedRegistrySnapshot({ revision: 4 });
  const options = {
    expectedRegistryId: "OURSELF-REFERENCE-CAPABILITY-REGISTRY",
    expectedKeyId: "REFERENCE-REGISTRY-KEY",
    publicKey: older.publicKey,
    validateSchema: () => true,
    now: Date.parse("2026-12-25T12:00:00Z")
  };
  expectCode(() => verifyCapabilityRegistrySnapshot(older.raw, { ...options, minimumRevision: 5 }), "REGISTRY_ROLLBACK_DETECTED");

  const current = makeSignedRegistrySnapshot({ revision: 5 });
  const currentOptions = { ...options, publicKey: current.publicKey, minimumRevision: 5 };
  expectCode(() => verifyCapabilityRegistrySnapshot(current.raw, currentOptions), "REGISTRY_BASELINE_DIGEST_REQUIRED");
  expectCode(() => verifyCapabilityRegistrySnapshot(current.raw, {
    ...currentOptions,
    previousSnapshotDigest: "f".repeat(64)
  }), "REGISTRY_REVISION_DIGEST_CONFLICT");

  const first = verifyCapabilityRegistrySnapshot(current.raw, { ...currentOptions, minimumRevision: 0 });
  const idempotent = verifyCapabilityRegistrySnapshot(current.raw, {
    ...currentOptions,
    previousSnapshotDigest: first.snapshotDigest
  });
  assert.equal(idempotent.snapshotDigest, first.snapshotDigest);
});

test("rejects duplicate registry record IDs and duplicate capability tuples", () => {
  const duplicateId = makeSignedRegistrySnapshot({
    entries: [makeRegistryEntry(), makeRegistryEntry()]
  });
  expectCode(() => verifyCapabilityRegistrySnapshot(duplicateId.raw, {
    expectedRegistryId: "OURSELF-REFERENCE-CAPABILITY-REGISTRY",
    expectedKeyId: "REFERENCE-REGISTRY-KEY",
    minimumRevision: 0,
    publicKey: duplicateId.publicKey,
    validateSchema: () => true,
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "REGISTRY_DUPLICATE_RECORD_ID");

  const duplicateTuple = makeSignedRegistrySnapshot({
    entries: [makeRegistryEntry(), makeRegistryEntry({ record_id: "registry-record-002" })]
  });
  expectCode(() => verifyCapabilityRegistrySnapshot(duplicateTuple.raw, {
    expectedRegistryId: "OURSELF-REFERENCE-CAPABILITY-REGISTRY",
    expectedKeyId: "REFERENCE-REGISTRY-KEY",
    minimumRevision: 0,
    publicKey: duplicateTuple.publicKey,
    validateSchema: () => true,
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "REGISTRY_DUPLICATE_CAPABILITY_TUPLE");
});

test("rejects record-digest mismatch and caller-selected endpoint URLs", () => {
  const badDigest = makeSignedRegistrySnapshot({
    entries: [makeRegistryEntry({ record_digest: "f".repeat(64) })]
  });
  const base = {
    expectedRegistryId: "OURSELF-REFERENCE-CAPABILITY-REGISTRY",
    expectedKeyId: "REFERENCE-REGISTRY-KEY",
    minimumRevision: 0,
    validateSchema: () => true,
    now: Date.parse("2026-12-25T12:00:00Z")
  };
  expectCode(() => verifyCapabilityRegistrySnapshot(badDigest.raw, { ...base, publicKey: badDigest.publicKey }), "REGISTRY_RECORD_DIGEST_MISMATCH");

  const arbitraryEndpoint = makeSignedRegistrySnapshot({
    entries: [makeRegistryEntry({ endpoint_ref: "https://attacker.invalid/execute" })]
  });
  expectCode(() => verifyCapabilityRegistrySnapshot(arbitraryEndpoint.raw, { ...base, publicKey: arbitraryEndpoint.publicKey }), "REGISTRY_ENDPOINT_REFERENCE_INVALID");
});

test("requires explicit admission requirement and valid record intervals", () => {
  const missingAdmission = makeRegistryEntry();
  delete missingAdmission.admission_required;
  refreshRegistryRecordDigest(missingAdmission);
  const missing = makeSignedRegistrySnapshot({ entries: [missingAdmission] });
  expectCode(() => verifyCapabilityRegistrySnapshot(missing.raw, {
    expectedRegistryId: "OURSELF-REFERENCE-CAPABILITY-REGISTRY",
    expectedKeyId: "REFERENCE-REGISTRY-KEY",
    minimumRevision: 0,
    publicKey: missing.publicKey,
    validateSchema: () => true,
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "REGISTRY_ADMISSION_REQUIREMENT_MISSING");

  const invalidInterval = makeSignedRegistrySnapshot({
    entries: [makeRegistryEntry({
      valid_from: "2026-12-31T00:00:00Z",
      valid_until: "2026-12-30T00:00:00Z"
    })]
  });
  expectCode(() => verifyCapabilityRegistrySnapshot(invalidInterval.raw, {
    expectedRegistryId: "OURSELF-REFERENCE-CAPABILITY-REGISTRY",
    expectedKeyId: "REFERENCE-REGISTRY-KEY",
    minimumRevision: 0,
    publicKey: invalidInterval.publicKey,
    validateSchema: () => true,
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "REGISTRY_ENTRY_VALIDITY_INVALID");
});

test("rejects expired, future-issued, and overlong registry snapshots", () => {
  const base = {
    expectedRegistryId: "OURSELF-REFERENCE-CAPABILITY-REGISTRY",
    expectedKeyId: "REFERENCE-REGISTRY-KEY",
    minimumRevision: 0,
    validateSchema: () => true,
    now: Date.parse("2026-12-25T12:00:00Z")
  };
  const expired = makeSignedRegistrySnapshot({ expiresAt: "2026-12-25T11:59:00Z" });
  expectCode(() => verifyCapabilityRegistrySnapshot(expired.raw, { ...base, publicKey: expired.publicKey }), "REGISTRY_SNAPSHOT_EXPIRED");

  const future = makeSignedRegistrySnapshot({ issuedAt: "2026-12-25T12:02:00Z" });
  expectCode(() => verifyCapabilityRegistrySnapshot(future.raw, { ...base, publicKey: future.publicKey }), "REGISTRY_ISSUED_IN_FUTURE");

  const overlong = makeSignedRegistrySnapshot({
    issuedAt: "2026-12-25T00:00:00Z",
    expiresAt: "2026-12-27T00:00:00Z"
  });
  expectCode(() => verifyCapabilityRegistrySnapshot(overlong.raw, { ...base, publicKey: overlong.publicKey }), "REGISTRY_SNAPSHOT_LIFETIME_EXCEEDED");
});

test("rejects registry provenance verified after snapshot issuance", () => {
  const entry = makeRegistryEntry({
    source_provenance: {
      source_repository: "example/reference",
      source_ref: "main",
      artifact_digest: "a".repeat(64),
      verified_at: "2026-12-25T12:00:00Z",
      verifier_ref: "REFERENCE-VERIFIER"
    }
  });
  const sample = makeSignedRegistrySnapshot({ entries: [entry] });
  expectCode(() => verifyCapabilityRegistrySnapshot(sample.raw, {
    expectedRegistryId: "OURSELF-REFERENCE-CAPABILITY-REGISTRY",
    expectedKeyId: "REFERENCE-REGISTRY-KEY",
    minimumRevision: 0,
    publicKey: sample.publicKey,
    validateSchema: () => true,
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "REGISTRY_PROVENANCE_AFTER_SNAPSHOT_ISSUANCE");
});

test("verifies an exact, short-lived OSOS ALLOW decision", () => {
  const sample = makeSignedOsosDecision();
  const result = verifyTestOsosDecision(sample);
  assert.equal(result.verified, true);
  assert.equal(result.decision, "ALLOW");
  assert.equal(result.decisionId, "OSOS-DECISION-REFERENCE-001");
  assert.deepEqual(result.scopes, ["read", "metadata.read"]);
});

test("requires a trusted schema validator for OSOS decisions", () => {
  const sample = makeSignedOsosDecision();
  expectCode(() => verifyOsosCapabilityDecision(sample.raw, {
    publicKey: sample.publicKey,
    expectedKeyId: "OSOS-KEY-001",
    expectedSubject: { workloadIdentityId: "WORKLOAD-REFERENCE-001", issuerRef: "WORKLOAD-ISSUER-001" },
    expectedTarget: { realityId: "REALITY-REFERENCE-001", nodeId: "NODE-REFERENCE-001" },
    expectedCapability: { capabilityId: "reference.read", version: "1.0.0" },
    requestedScopes: ["read"],
    expectedPolicyDigest: "sha256:" + "a".repeat(64),
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "OSOS_SCHEMA_VALIDATOR_REQUIRED");
  expectCode(() => verifyOsosCapabilityDecision(sample.raw, {
    publicKey: sample.publicKey,
    expectedKeyId: "OSOS-KEY-001",
    validateSchema: () => false,
    expectedSubject: { workloadIdentityId: "WORKLOAD-REFERENCE-001", issuerRef: "WORKLOAD-ISSUER-001" },
    expectedTarget: { realityId: "REALITY-REFERENCE-001", nodeId: "NODE-REFERENCE-001" },
    expectedCapability: { capabilityId: "reference.read", version: "1.0.0" },
    requestedScopes: ["read"],
    expectedPolicyDigest: "sha256:" + "a".repeat(64),
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "OSOS_SCHEMA_INVALID");
});

test("rejects OSOS DENY decisions and exact-binding mismatches", () => {
  const denied = makeSignedOsosDecision({ decision: "DENY" });
  expectCode(() => verifyTestOsosDecision(denied), "OSOS_DECISION_DENIED");

  const sample = makeSignedOsosDecision();
  expectCode(() => verifyTestOsosDecision(sample, {
    expectedSubject: { workloadIdentityId: "OTHER-WORKLOAD", issuerRef: "WORKLOAD-ISSUER-001" }
  }), "OSOS_DECISION_BINDING_MISMATCH");
  expectCode(() => verifyTestOsosDecision(sample, {
    expectedTarget: { realityId: "OTHER-REALITY", nodeId: "NODE-REFERENCE-001" }
  }), "OSOS_DECISION_BINDING_MISMATCH");
  expectCode(() => verifyTestOsosDecision(sample, {
    expectedCapability: { capabilityId: "other.capability", version: "1.0.0" }
  }), "OSOS_DECISION_BINDING_MISMATCH");
  expectCode(() => verifyTestOsosDecision(sample, {
    expectedPolicyDigest: "sha256:" + "b".repeat(64)
  }), "OSOS_DECISION_BINDING_MISMATCH");
  expectCode(() => verifyTestOsosDecision(sample, {
    expectedKeyId: "UNTRUSTED-OSOS-KEY"
  }), "OSOS_DECISION_BINDING_MISMATCH");
});

test("enforces OSOS scope subsets and rejects duplicate scope claims", () => {
  const sample = makeSignedOsosDecision();
  expectCode(() => verifyTestOsosDecision(sample, {
    requestedScopes: ["write"]
  }), "OSOS_DECISION_SCOPE_EXCEEDED");
  expectCode(() => verifyTestOsosDecision(sample, {
    requestedScopes: ["read", "read"]
  }), "OSOS_EXPECTED_BINDING_INVALID");

  const duplicateGrant = makeSignedOsosDecision({ scopes: ["read", "read"] });
  expectCode(() => verifyTestOsosDecision(duplicateGrant), "OSOS_SCHEMA_INVALID");
});

test("rejects expired, future-issued, and overlong OSOS decisions", () => {
  const expired = makeSignedOsosDecision({ expiresAt: "2026-12-25T11:59:59Z" });
  expectCode(() => verifyTestOsosDecision(expired), "OSOS_DECISION_EXPIRED");

  const future = makeSignedOsosDecision({
    issuedAt: "2026-12-25T12:01:00Z",
    expiresAt: "2026-12-25T12:01:30Z"
  });
  expectCode(() => verifyTestOsosDecision(future), "OSOS_DECISION_ISSUED_IN_FUTURE");

  const overlong = makeSignedOsosDecision({
    issuedAt: "2026-12-25T11:58:00Z",
    expiresAt: "2026-12-25T12:01:00Z"
  });
  expectCode(() => verifyTestOsosDecision(overlong), "OSOS_DECISION_LIFETIME_EXCEEDED");
});

test("resolves a registered capability only with a matching verified OSOS ALLOW decision", () => {
  const registry = verifyTestRegistry();
  const decision = verifyTestOsosDecision(makeSignedOsosDecision());
  const result = resolveCapabilityFromRegistry({
    verifiedRegistry: registry,
    request: makeCapabilityRequest(),
    verifiedDecision: decision,
    now: Date.parse("2026-12-25T12:00:00Z")
  });
  assert.equal(result.verified, true);
  assert.equal(result.endpointRef, "urn:ourself:endpoint:node-reference-read");
  assert.equal(result.admissionRequired, true);
  assert.equal(result.ososDecisionId, "OSOS-DECISION-REFERENCE-001");
});

test("blocks admission-required capabilities when the OSOS decision is missing or unverified", () => {
  const registry = verifyTestRegistry();
  const request = makeCapabilityRequest();
  expectCode(() => resolveCapabilityFromRegistry({
    verifiedRegistry: registry,
    request,
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "OSOS_ADMISSION_DECISION_REQUIRED");

  const validDecision = verifyTestOsosDecision(makeSignedOsosDecision());
  expectCode(() => resolveCapabilityFromRegistry({
    verifiedRegistry: registry,
    request,
    verifiedDecision: { ...validDecision },
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "OSOS_ADMISSION_DECISION_REQUIRED");
});

test("allows a capability without OSOS admission only when the registry explicitly says false", () => {
  const registry = verifyTestRegistry({ admission_required: false });
  const result = resolveCapabilityFromRegistry({
    verifiedRegistry: registry,
    request: makeCapabilityRequest(),
    now: Date.parse("2026-12-25T12:00:00Z")
  });
  assert.equal(result.admissionRequired, false);
  assert.equal(result.ososDecisionId, null);
});

test("enforces registry scope, lifecycle status, and record validity", () => {
  const registry = verifyTestRegistry();
  const decision = verifyTestOsosDecision(makeSignedOsosDecision());
  expectCode(() => resolveCapabilityFromRegistry({
    verifiedRegistry: registry,
    request: makeCapabilityRequest({ requestedScopes: ["write"] }),
    verifiedDecision: decision,
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "CAPABILITY_SCOPE_EXCEEDED");

  const suspended = verifyTestRegistry({ status: "SUSPENDED" });
  expectCode(() => resolveCapabilityFromRegistry({
    verifiedRegistry: suspended,
    request: makeCapabilityRequest(),
    verifiedDecision: decision,
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "CAPABILITY_NOT_ACTIVE");

  const future = verifyTestRegistry({ valid_from: "2026-12-25T12:01:00Z" });
  expectCode(() => resolveCapabilityFromRegistry({
    verifiedRegistry: future,
    request: makeCapabilityRequest(),
    verifiedDecision: decision,
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "CAPABILITY_NOT_YET_VALID");

  const expired = verifyTestRegistry({ valid_until: "2026-12-25T11:59:00Z" });
  expectCode(() => resolveCapabilityFromRegistry({
    verifiedRegistry: expired,
    request: makeCapabilityRequest(),
    verifiedDecision: decision,
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "CAPABILITY_RECORD_EXPIRED");
});

test("requires the OSOS decision to bind the exact request identity and capability", () => {
  const registry = verifyTestRegistry();
  const otherSubjectSample = makeSignedOsosDecision({ subjectId: "OTHER-WORKLOAD" });
  const otherSubjectDecision = verifyTestOsosDecision(otherSubjectSample, {
    expectedSubject: {
      workloadIdentityId: "OTHER-WORKLOAD",
      issuerRef: "WORKLOAD-ISSUER-001"
    }
  });
  expectCode(() => resolveCapabilityFromRegistry({
    verifiedRegistry: registry,
    request: makeCapabilityRequest(),
    verifiedDecision: otherSubjectDecision,
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "OSOS_ADMISSION_BINDING_MISMATCH");
});

test("rejects forged registry objects, unknown capabilities, and expired snapshots", () => {
  const registry = verifyTestRegistry();
  const decision = verifyTestOsosDecision(makeSignedOsosDecision());
  expectCode(() => resolveCapabilityFromRegistry({
    verifiedRegistry: { ...registry },
    request: makeCapabilityRequest(),
    verifiedDecision: decision,
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "REGISTRY_VERIFICATION_REQUIRED");

  expectCode(() => resolveCapabilityFromRegistry({
    verifiedRegistry: registry,
    request: makeCapabilityRequest({ capabilityId: "unknown.capability" }),
    verifiedDecision: decision,
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "CAPABILITY_NOT_REGISTERED");

  const shortLived = verifyTestRegistry({}, { expiresAt: "2026-12-25T12:01:00Z" });
  expectCode(() => resolveCapabilityFromRegistry({
    verifiedRegistry: shortLived,
    request: makeCapabilityRequest(),
    verifiedDecision: decision,
    now: Date.parse("2026-12-25T12:02:00Z")
  }), "REGISTRY_SNAPSHOT_EXPIRED");
});

test("computes the canonical digest of the complete request object", () => {
  const request = makeExecutionRequest();
  const first = computeCanonicalRequestDigest(request.raw, {
    validateSchema: validateExecutionRequestSchema
  });
  const reordered = {
    proof_of_possession: request.request.proof_of_possession,
    nonce: request.request.nonce,
    request_id: request.request.request_id,
    ...Object.fromEntries(Object.entries(request.request).filter(([key]) =>
      !["proof_of_possession", "nonce", "request_id"].includes(key)
    ))
  };
  const second = computeCanonicalRequestDigest(Buffer.from(JSON.stringify(reordered)), {
    validateSchema: validateExecutionRequestSchema
  });
  assert.equal(first.requestDigest, second.requestDigest);

  const changedProof = structuredClone(request.request);
  changedProof.proof_of_possession.signature = Buffer.alloc(64, 1).toString("base64");
  const third = computeCanonicalRequestDigest(Buffer.from(JSON.stringify(changedProof)), {
    validateSchema: validateExecutionRequestSchema
  });
  assert.notEqual(first.requestDigest, third.requestDigest);
});

test("verifies a resolver attestation against the exact request, registry, target, and OSOS decision", () => {
  const context = makeResolutionContext();
  const sample = makeSignedResolutionAttestation(context);
  const result = verifyTestResolutionAttestation(context, sample);
  assert.equal(result.verified, true);
  assert.equal(result.requestDigest, sample.requestDigest);
  assert.equal(result.endpointRef, "urn:ourself:endpoint:node-reference-read");
  assert.equal(result.resolverIdentityRef, "RESOLVER-IDENTITY-001");
});

test("rejects a request whose canonical digest differs from the attestation", () => {
  const context = makeResolutionContext();
  const sample = makeSignedResolutionAttestation(context);
  const changedRequest = structuredClone(context.request);
  changedRequest.payload.resource_ref = "urn:ourself:resource:changed";
  const changedContext = {
    ...context,
    requestRaw: Buffer.from(JSON.stringify(changedRequest))
  };
  expectCode(() => verifyTestResolutionAttestation(changedContext, sample), "ATTESTATION_REQUEST_BINDING_MISMATCH");
});

test("rejects registry, target, capability, and resolver identity substitutions", () => {
  const context = makeResolutionContext();

  const wrongRegistry = makeSignedResolutionAttestation(context, {
    mutate: attestation => { attestation.registry_binding.revision += 1; }
  });
  expectCode(() => verifyTestResolutionAttestation(context, wrongRegistry), "ATTESTATION_REGISTRY_BINDING_MISMATCH");

  const wrongCapability = makeSignedResolutionAttestation(context, {
    mutate: attestation => { attestation.capability_binding.allowed_scopes.push("admin"); }
  });
  expectCode(() => verifyTestResolutionAttestation(context, wrongCapability), "ATTESTATION_CAPABILITY_BINDING_MISMATCH");

  const wrongResolver = makeSignedResolutionAttestation(context, {
    mutate: attestation => { attestation.verifier.identity_ref = "OTHER-RESOLVER"; }
  });
  expectCode(() => verifyTestResolutionAttestation(context, wrongResolver), "ATTESTATION_RESOLVER_IDENTITY_MISMATCH");
});

test("binds the resolver attestation to the trusted audience and TLS identity", () => {
  const context = makeResolutionContext();
  const sample = makeSignedResolutionAttestation(context);
  expectCode(() => verifyTestResolutionAttestation(context, sample, {
    expectedTargetBinding: {
      audience: "different-audience",
      tlsIdentityRef: "TLS-IDENTITY-REFERENCE-001"
    }
  }), "ATTESTATION_REQUEST_RESOLUTION_MISMATCH");
  expectCode(() => verifyTestResolutionAttestation(context, sample, {
    expectedTargetBinding: {
      audience: "ourself-pipe-portal",
      tlsIdentityRef: "DIFFERENT-TLS-IDENTITY"
    }
  }), "ATTESTATION_TARGET_BINDING_MISMATCH");
});

test("enforces attestation time bounds against request, registry, record, and OSOS decision", () => {
  const context = makeResolutionContext();
  const expired = makeSignedResolutionAttestation(context, {
    expiresAt: "2026-12-25T11:59:59Z"
  });
  expectCode(() => verifyTestResolutionAttestation(context, expired), "ATTESTATION_EXPIRED_OR_INVALID");

  const tooLong = makeSignedResolutionAttestation(context, {
    expiresAt: "2026-12-25T12:01:00Z"
  });
  expectCode(() => verifyTestResolutionAttestation(context, tooLong), "ATTESTATION_LIFETIME_EXCEEDED");

  const beyondDecision = makeSignedResolutionAttestation(context, {
    expiresAt: "2026-12-25T12:00:40Z"
  });
  expectCode(() => verifyTestResolutionAttestation(context, beyondDecision, {
    maxAttestationLifetimeMs: 60_000
  }), "ATTESTATION_EXPIRY_EXCEEDS_AUTHORITY_BOUND");

  const futureResolved = makeSignedResolutionAttestation(context, {
    resolvedAt: "2026-12-25T12:01:00Z",
    expiresAt: "2026-12-25T12:01:10Z"
  });
  expectCode(() => verifyTestResolutionAttestation(context, futureResolved), "ATTESTATION_RESOLVED_IN_FUTURE");
});

test("verifies resolver attestations for explicitly non-admission capabilities", () => {
  const context = makeResolutionContext({ admissionRequired: false });
  const sample = makeSignedResolutionAttestation(context);
  const result = verifyTestResolutionAttestation(context, sample);
  assert.equal(result.verified, true);
  assert.equal(result.endpointRef, "urn:ourself:endpoint:node-reference-read");
});

test("requires branded verified context and a trusted endpoint binding", () => {
  const context = makeResolutionContext();
  const sample = makeSignedResolutionAttestation(context);
  expectCode(() => verifyTestResolutionAttestation(context, sample, {
    verifiedResolution: { ...context.verifiedResolution }
  }), "CAPABILITY_RESOLUTION_VERIFICATION_REQUIRED");
  expectCode(() => verifyTestResolutionAttestation(context, sample, {
    verifiedRegistry: { ...context.verifiedRegistry }
  }), "REGISTRY_VERIFICATION_REQUIRED");
  expectCode(() => verifyTestResolutionAttestation(context, sample, {
    expectedTargetBinding: null
  }), "TRUSTED_ENDPOINT_BINDING_REQUIRED");
});

test("requires both request and attestation schema validators", () => {
  const context = makeResolutionContext();
  const sample = makeSignedResolutionAttestation(context);
  expectCode(() => verifyCapabilityResolutionAttestation(sample.raw, {
    requestRawBytes: context.requestRaw,
    validateRequestSchema: validateExecutionRequestSchema,
    verifiedRegistry: context.verifiedRegistry,
    verifiedResolution: context.verifiedResolution,
    verifiedDecision: context.verifiedDecision,
    expectedTargetBinding: context.expectedTargetBinding,
    expectedResolverIdentityRef: "RESOLVER-IDENTITY-001",
    expectedKeyId: "RESOLVER-KEY-001",
    publicKey: sample.publicKey,
    now: Date.parse("2026-12-25T12:00:00Z")
  }), "ATTESTATION_SCHEMA_VALIDATOR_REQUIRED");

  expectCode(() => verifyTestResolutionAttestation(context, sample, {
    validateRequestSchema: undefined
  }), "REQUEST_SCHEMA_VALIDATOR_REQUIRED");
});

test("rejects resolver signatures from the wrong domain and tampered signatures", () => {
  const context = makeResolutionContext();
  const wrongDomain = makeSignedResolutionAttestation(context, {
    signingDomain: SIGNING_DOMAINS.CAPABILITY_REGISTRY_SNAPSHOT
  });
  expectCode(() => verifyTestResolutionAttestation(context, wrongDomain), "SIGNATURE_VERIFICATION_FAILED");

  const tampered = makeSignedResolutionAttestation(context);
  tampered.attestation.target_binding.endpoint_ref = "urn:ourself:endpoint:tampered";
  tampered.raw = Buffer.from(JSON.stringify(tampered.attestation));
  expectCode(() => verifyTestResolutionAttestation(context, tampered), "ATTESTATION_TARGET_BINDING_MISMATCH");
});

test("rejects expired requests and endpoint-map leases that outlive their trust window", () => {
  const context = makeResolutionContext();
  const sample = makeSignedResolutionAttestation(context);
  const expiredRequest = structuredClone(context.request);
  expiredRequest.expires_at = "2026-12-25T11:59:59Z";
  const expiredContext = {
    ...context,
    requestRaw: Buffer.from(JSON.stringify(expiredRequest))
  };
  expectCode(() => verifyTestResolutionAttestation(expiredContext, sample), "REQUEST_EXPIRED");

  expectCode(() => verifyTestResolutionAttestation(context, sample, {
    expectedTargetBinding: {
      audience: "ourself-pipe-portal",
      tlsIdentityRef: "TLS-IDENTITY-REFERENCE-001",
      validUntil: "2026-12-25T12:00:10Z"
    }
  }), "ATTESTATION_EXPIRY_EXCEEDS_AUTHORITY_BOUND");
});

test("rejects unverified OSOS decisions and invalid schema-validator results in attestation verification", () => {
  const context = makeResolutionContext();
  const sample = makeSignedResolutionAttestation(context);
  expectCode(() => verifyTestResolutionAttestation(context, sample, {
    verifiedDecision: { ...context.verifiedDecision }
  }), "OSOS_ADMISSION_DECISION_REQUIRED");
  expectCode(() => verifyTestResolutionAttestation(context, sample, {
    validateAttestationSchema: () => false
  }), "ATTESTATION_SCHEMA_INVALID");
  expectCode(() => verifyTestResolutionAttestation(context, sample, {
    validateRequestSchema: () => false
  }), "REQUEST_SCHEMA_INVALID");
});

test("requires a trusted schema validator for PIPE|PORTAL policy authorization", () => {
  const { policy, publicKey } = makeSignedPortalPolicy();
  const base = {
    publicKey,
    expectedKeyId: "PORTAL-POLICY-KEY-001"
  };
  expectCode(() => verifyPipePortalPolicyAuthorization(Buffer.from(JSON.stringify(policy)), base), "POLICY_SCHEMA_VALIDATOR_REQUIRED");
  expectCode(() => verifyPipePortalPolicyAuthorization(Buffer.from(JSON.stringify(policy)), {
    ...base,
    validateSchema: () => false
  }), "POLICY_SCHEMA_INVALID");
});

test("verifies the nested PIPE|PORTAL policy authorization projection", () => {
  const { policy, publicKey, policyDigest } = makeSignedPortalPolicy();
  const result = verifyPipePortalPolicyAuthorization(Buffer.from(JSON.stringify(policy)), {
    publicKey,
    expectedKeyId: "PORTAL-POLICY-KEY-001",
    validateSchema: validatePolicySchema
  });
  assert.equal(result.verified, true);
  assert.equal(result.policyDigest, policyDigest);
  assert.equal(result.authorizingDecisionRef, "OSOS-POLICY-DECISION-001");
});

test("rejects a policy mutation that changes the policy digest", () => {
  const { policy, publicKey } = makeSignedPortalPolicy();
  policy.audiences.push("attacker-selected-audience");
  expectCode(() => verifyPipePortalPolicyAuthorization(Buffer.from(JSON.stringify(policy)), {
    publicKey,
    expectedKeyId: "PORTAL-POLICY-KEY-001",
    validateSchema: validatePolicySchema
  }), "POLICY_DIGEST_MISMATCH");
});

test("rejects changed authorization claims and an untrusted policy key ID", () => {
  const { policy, publicKey } = makeSignedPortalPolicy();
  const changedClaim = structuredClone(policy);
  changedClaim.policy_authorization.authorized_by = "UNTRUSTED-ISSUER";
  expectCode(() => verifyPipePortalPolicyAuthorization(Buffer.from(JSON.stringify(changedClaim)), {
    publicKey,
    expectedKeyId: "PORTAL-POLICY-KEY-001",
    validateSchema: validatePolicySchema
  }), "SIGNATURE_VERIFICATION_FAILED");

  expectCode(() => verifyPipePortalPolicyAuthorization(Buffer.from(JSON.stringify(policy)), {
    publicKey,
    expectedKeyId: "OTHER-KEY-ID",
    validateSchema: validatePolicySchema
  }), "TRUSTED_KEY_ID_MISMATCH");
});

test("requires an externally supplied policy key ID and rejects wrong-domain signatures", () => {
  const valid = makeSignedPortalPolicy();
  expectCode(() => verifyPipePortalPolicyAuthorization(Buffer.from(JSON.stringify(valid.policy)), {
    publicKey: valid.publicKey
  }), "TRUSTED_KEY_ID_REQUIRED");

  const wrongDomain = makeSignedPortalPolicy(SIGNING_DOMAINS.CAPABILITY_REGISTRY_SNAPSHOT);
  expectCode(() => verifyPipePortalPolicyAuthorization(Buffer.from(JSON.stringify(wrongDomain.policy)), {
    publicKey: wrongDomain.publicKey,
    expectedKeyId: "PORTAL-POLICY-KEY-001",
    validateSchema: validatePolicySchema
  }), "SIGNATURE_VERIFICATION_FAILED");
});

test("forces nested policy authorization through its dedicated projection verifier", () => {
  const { publicKey } = generateKeyPairSync("ed25519");
  const envelope = {
    payload: true,
    signature: { algorithm: "EdDSA", value: Buffer.alloc(64).toString("base64") }
  };
  expectCode(() => verifyEd25519Contract(Buffer.from(JSON.stringify(envelope)), {
    domain: SIGNING_DOMAINS.PIPE_PORTAL_POLICY_AUTHORIZATION,
    publicKey
  }), "POLICY_AUTHORIZATION_REQUIRES_PROJECTION_VERIFIER");
});

test("rejects unknown signature domains", () => {
  const unknownDomain = "OURSELF:UNKNOWN:0.1.0" + String.fromCharCode(10);
  expectCode(() => buildDomainSeparatedSigningBytes(unknownDomain, "{}"), "SIGNATURE_DOMAIN_UNSUPPORTED");
});

test("does not accept caller-selected key material from the envelope", () => {
  const attacker = generateKeyPairSync("ed25519");
  const trusted = generateKeyPairSync("ed25519");
  const unsigned = {
    payload: true,
    signer: { public_key_pem: attacker.publicKey.export({ type: "spki", format: "pem" }).toString() }
  };
  const signature = sign(null, buildDomainSeparatedSigningBytes(
    SIGNING_DOMAINS.CAPABILITY_REGISTRY_SNAPSHOT, canonicalize(unsigned)
  ), attacker.privateKey).toString("base64");
  const envelope = { ...unsigned, signature: { algorithm: "EdDSA", value: signature } };
  expectCode(() => verifyEd25519Contract(Buffer.from(JSON.stringify(envelope)), {
    domain: SIGNING_DOMAINS.CAPABILITY_REGISTRY_SNAPSHOT,
    publicKey: trusted.publicKey
  }), "SIGNATURE_VERIFICATION_FAILED");
});