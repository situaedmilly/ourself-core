import { createHash, createPublicKey, verify as verifySignature } from "node:crypto";
import { TextDecoder } from "node:util";
import { parse, iterator } from "@humanwhocodes/momoa";
import canonicalize from "canonicalize";

export const SIGNING_DOMAINS = Object.freeze({
  OSOS_CAPABILITY_DECISION: "OURSELF:OSOS-CAPABILITY-DECISION:0.1.0\n",
  PIPE_PORTAL_POLICY_AUTHORIZATION: "OURSELF:PIPE-PORTAL-POLICY-AUTHORIZATION:0.1.0\n",
  CAPABILITY_REGISTRY_SNAPSHOT: "OURSELF:CAPABILITY-REGISTRY-SNAPSHOT:0.1.0\n",
  CAPABILITY_RESOLUTION_ATTESTATION: "OURSELF:CAPABILITY-RESOLUTION-ATTESTATION:0.1.0\n",
  EXECUTION_RECEIPT: "OURSELF:EXECUTION-RECEIPT:0.1.0\n"
});

const ALLOWED_DOMAINS = new Set(Object.values(SIGNING_DOMAINS));
const VERIFIED_REGISTRIES = new WeakSet();
const VERIFIED_OSOS_DECISIONS = new WeakSet();
const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export class StrictJcsError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = "StrictJcsError";
    this.code = code;
  }
}

function reject(code, message) {
  throw new StrictJcsError(code, message);
}

function assertWellFormedUnicode(value) {
  for (let index = 0; index < value.length; index += 1) {
    const current = value.charCodeAt(index);
    if (current >= 0xd800 && current <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) reject("INVALID_UNICODE_SURROGATE");
      index += 1;
    } else if (current >= 0xdc00 && current <= 0xdfff) {
      reject("INVALID_UNICODE_SURROGATE");
    }
  }
}

function toInputBytes(input) {
  if (typeof input === "string") {
    assertWellFormedUnicode(input);
    return Buffer.from(input, "utf8");
  }
  if (Buffer.isBuffer(input)) return Buffer.from(input);
  if (input instanceof Uint8Array) return Buffer.from(input);
  reject("RAW_JSON_INPUT_TYPE_INVALID");
}

function validateAst(ast, { maxDepth, maxNodes }) {
  let depth = 0;
  let nodeCount = 0;
  for (const { node, phase } of iterator(ast)) {
    const isContainer = node.type === "Object" || node.type === "Array";
    if (phase === "enter") {
      nodeCount += 1;
      if (nodeCount > maxNodes) reject("JSON_NODE_LIMIT_EXCEEDED");
      if (isContainer) {
        depth += 1;
        if (depth > maxDepth) reject("JSON_NESTING_LIMIT_EXCEEDED");
      }
      if (node.type === "Object") {
        const names = new Set();
        for (const member of node.members) {
          const name = member.name.value;
          assertWellFormedUnicode(name);
          if (names.has(name)) reject("DUPLICATE_JSON_MEMBER");
          names.add(name);
        }
      } else if (node.type === "String") {
        assertWellFormedUnicode(node.value);
      } else if (node.type === "Number" && !Number.isFinite(node.value)) {
        reject("NON_FINITE_JSON_NUMBER");
      }
    } else if (phase === "exit" && isContainer) {
      depth -= 1;
    }
  }
}

export function parseStrictJsonBytes(input, {
  maxBytes = 1_048_576,
  maxDepth = 64,
  maxNodes = 100_000
} = {}) {
  const bytes = toInputBytes(input);
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 ||
      !Number.isSafeInteger(maxDepth) || maxDepth < 1 ||
      !Number.isSafeInteger(maxNodes) || maxNodes < 1) {
    reject("PARSER_LIMIT_CONFIGURATION_INVALID");
  }
  if (bytes.byteLength > maxBytes) reject("RAW_JSON_INPUT_TOO_LARGE");
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    reject("UTF8_BOM_NOT_ALLOWED");
  }

  let text;
  try {
    text = utf8Decoder.decode(bytes);
  } catch {
    reject("INVALID_UTF8");
  }

  let ast;
  try {
    ast = parse(text, { mode: "json" });
  } catch {
    reject("INVALID_JSON");
  }
  validateAst(ast, { maxDepth, maxNodes });

  let value;
  try {
    value = JSON.parse(text);
  } catch {
    reject("INVALID_JSON");
  }

  deepFreeze(value);
  let canonical;
  try {
    canonical = canonicalize(value);
  } catch {
    reject("JCS_CANONICALIZATION_FAILED");
  }
  if (typeof canonical !== "string") reject("JCS_CANONICALIZATION_FAILED");

  return Object.freeze({
    value,
    canonical,
    rawDigest: createHash("sha256").update(bytes).digest("hex")
  });
}

export function canonicalizeSignedContract(input, {
  signatureMember = "signature",
  maxBytes = 1_048_576
} = {}) {
  const parsed = parseStrictJsonBytes(input, { maxBytes });
  if (
    parsed.value === null ||
    typeof parsed.value !== "object" ||
    Array.isArray(parsed.value) ||
    !Object.hasOwn(parsed.value, signatureMember)
  ) {
    reject("SIGNED_CONTRACT_SIGNATURE_MEMBER_MISSING");
  }

  const signature = parsed.value[signatureMember];
  if (!signature || typeof signature !== "object" || Array.isArray(signature)) {
    reject("SIGNED_CONTRACT_SIGNATURE_SHAPE_INVALID");
  }

  const unsigned = { ...parsed.value };
  delete unsigned[signatureMember];
  Object.freeze(unsigned);
  const canonicalUnsigned = canonicalize(unsigned);
  return Object.freeze({
    value: parsed.value,
    signature,
    unsigned,
    canonicalUnsigned,
    canonicalBytes: Buffer.from(canonicalUnsigned, "utf8"),
    rawDigest: parsed.rawDigest,
    canonicalDigest: createHash("sha256").update(canonicalUnsigned, "utf8").digest("hex")
  });
}

export function buildDomainSeparatedSigningBytes(domain, canonicalUnsigned) {
  if (!ALLOWED_DOMAINS.has(domain)) reject("SIGNATURE_DOMAIN_UNSUPPORTED");
  if (typeof canonicalUnsigned !== "string") reject("CANONICAL_PAYLOAD_INVALID");
  return Buffer.concat([Buffer.from(domain, "utf8"), Buffer.from(canonicalUnsigned, "utf8")]);
}

function verifyEd25519Payload({
  domain,
  canonicalUnsigned,
  signature,
  publicKey,
  expectedKeyId
}) {
  if (signature.algorithm !== "EdDSA") reject("SIGNATURE_ALGORITHM_UNSUPPORTED");
  if (expectedKeyId !== undefined && signature.key_id !== expectedKeyId) {
    reject("TRUSTED_KEY_ID_MISMATCH");
  }
  const encoding = signature.encoding ?? "base64";
  if (encoding !== "base64") reject("SIGNATURE_ENCODING_UNSUPPORTED");
  const encodedSignature = signature.value;
  if (typeof encodedSignature !== "string" || encodedSignature.length === 0) {
    reject("SIGNATURE_VALUE_INVALID");
  }

  const signatureBytes = Buffer.from(encodedSignature, "base64");
  if (signatureBytes.length !== 64 || signatureBytes.toString("base64") !== encodedSignature) {
    reject("SIGNATURE_BYTES_INVALID");
  }

  let key;
  try {
    key = publicKey?.type === "public" ? publicKey : createPublicKey(publicKey);
  } catch {
    reject("TRUSTED_PUBLIC_KEY_INVALID");
  }
  if (key.asymmetricKeyType !== "ed25519") reject("TRUSTED_PUBLIC_KEY_ALGORITHM_MISMATCH");

  const signingBytes = buildDomainSeparatedSigningBytes(domain, canonicalUnsigned);
  let verified = false;
  try {
    verified = verifySignature(null, signingBytes, key, signatureBytes);
  } catch {
    reject("SIGNATURE_VERIFICATION_ERROR");
  }
  if (!verified) reject("SIGNATURE_VERIFICATION_FAILED");

  return Object.freeze({
    verified: true,
    signatureAlgorithm: "EdDSA",
    canonicalDigest: createHash("sha256").update(canonicalUnsigned, "utf8").digest("hex")
  });
}

export function verifyEd25519Contract(input, {
  domain,
  publicKey,
  expectedKeyId,
  signatureMember = "signature",
  maxBytes = 1_048_576
}) {
  if (domain === SIGNING_DOMAINS.PIPE_PORTAL_POLICY_AUTHORIZATION) {
    reject("POLICY_AUTHORIZATION_REQUIRES_PROJECTION_VERIFIER");
  }
  const contract = canonicalizeSignedContract(input, { signatureMember, maxBytes });
  const keyId = contract.signature.key_id ??
    contract.value.issuer?.key_id ??
    contract.value.verifier?.key_id;
  if (expectedKeyId !== undefined && keyId !== expectedKeyId) {
    reject("TRUSTED_KEY_ID_MISMATCH");
  }
  const signature = {
    ...contract.signature,
    algorithm: contract.signature.algorithm ?? contract.value.verifier?.algorithm,
    key_id: keyId
  };
  const verified = verifyEd25519Payload({
    domain,
    canonicalUnsigned: contract.canonicalUnsigned,
    signature,
    publicKey,
    expectedKeyId
  });
  return Object.freeze({
    ...verified,
    canonicalObject: contract.value,
    canonicalUnsigned: contract.canonicalUnsigned,
    rawDigest: contract.rawDigest
  });
}

export function verifyPipePortalPolicyAuthorization(input, {
  publicKey,
  expectedKeyId,
  validateSchema,
  maxBytes = 1_048_576
}) {
  if (typeof expectedKeyId !== "string" || expectedKeyId.length === 0) {
    reject("TRUSTED_KEY_ID_REQUIRED");
  }
  if (typeof validateSchema !== "function") reject("POLICY_SCHEMA_VALIDATOR_REQUIRED");
  const parsed = parseStrictJsonBytes(input, { maxBytes });
  let schemaValid = false;
  try {
    schemaValid = validateSchema(parsed.value) === true;
  } catch {
    reject("POLICY_SCHEMA_VALIDATION_ERROR");
  }
  if (!schemaValid) reject("POLICY_SCHEMA_INVALID");
  const policy = parsed.value;
  const authorization = policy?.policy_authorization;
  if (
    policy === null ||
    typeof policy !== "object" ||
    Array.isArray(policy) ||
    typeof policy.policy_id !== "string" ||
    policy.policy_id.length === 0 ||
    !authorization ||
    typeof authorization !== "object" ||
    Array.isArray(authorization)
  ) {
    reject("POLICY_AUTHORIZATION_SHAPE_INVALID");
  }

  const {
    authorizing_decision_ref: decisionRef,
    authorized_by: authorizedBy,
    authorized_at: authorizedAt,
    policy_digest: declaredPolicyDigest,
    signature
  } = authorization;
  if (
    typeof decisionRef !== "string" || decisionRef.length === 0 ||
    typeof authorizedBy !== "string" || authorizedBy.length === 0 ||
    typeof authorizedAt !== "string" ||
    typeof declaredPolicyDigest !== "string" ||
    !/^sha256:[a-f0-9]{64}$/.test(declaredPolicyDigest) ||
    !signature || typeof signature !== "object" || Array.isArray(signature)
  ) {
    reject("POLICY_AUTHORIZATION_SHAPE_INVALID");
  }

  if (signature.key_id !== expectedKeyId) reject("TRUSTED_KEY_ID_MISMATCH");
  const unsignedPolicy = { ...policy };
  delete unsignedPolicy.policy_authorization;
  Object.freeze(unsignedPolicy);
  const canonicalPolicy = canonicalize(unsignedPolicy);
  const computedPolicyDigest = "sha256:" +
    createHash("sha256").update(canonicalPolicy, "utf8").digest("hex");
  if (computedPolicyDigest !== declaredPolicyDigest) reject("POLICY_DIGEST_MISMATCH");

  const projection = {
    policy_id: policy.policy_id,
    policy_digest: declaredPolicyDigest,
    authorizing_decision_ref: decisionRef,
    authorized_by: authorizedBy,
    authorized_at: authorizedAt
  };
  const canonicalAuthorization = canonicalize(projection);
  const verified = verifyEd25519Payload({
    domain: SIGNING_DOMAINS.PIPE_PORTAL_POLICY_AUTHORIZATION,
    canonicalUnsigned: canonicalAuthorization,
    signature,
    publicKey,
    expectedKeyId
  });

  return Object.freeze({
    ...verified,
    policyId: policy.policy_id,
    policyDigest: computedPolicyDigest,
    authorizingDecisionRef: decisionRef,
    authorizedBy,
    authorizedAt,
    keyId: signature.key_id,
    rawDigest: parsed.rawDigest
  });
}

export function verifyCapabilityRegistrySnapshot(input, {
  expectedRegistryId,
  expectedKeyId,
  minimumRevision,
  previousSnapshotDigest,
  publicKey,
  validateSchema,
  now = Date.now(),
  maxClockSkewMs = 30_000,
  maxSnapshotLifetimeMs = 86_400_000,
  maxBytes = 1_048_576
}) {
  if (typeof validateSchema !== "function") reject("REGISTRY_SCHEMA_VALIDATOR_REQUIRED");
  if (typeof expectedRegistryId !== "string" || expectedRegistryId.length === 0) {
    reject("EXPECTED_REGISTRY_ID_REQUIRED");
  }
  if (typeof expectedKeyId !== "string" || expectedKeyId.length === 0) {
    reject("TRUSTED_KEY_ID_REQUIRED");
  }
  if (!Number.isSafeInteger(minimumRevision) || minimumRevision < 0) {
    reject("REGISTRY_REVISION_FLOOR_INVALID");
  }
  if (!Number.isSafeInteger(now) ||
      !Number.isSafeInteger(maxClockSkewMs) || maxClockSkewMs < 0 ||
      !Number.isSafeInteger(maxSnapshotLifetimeMs) || maxSnapshotLifetimeMs < 1) {
    reject("REGISTRY_TIME_POLICY_INVALID");
  }

  const parsed = parseStrictJsonBytes(input, { maxBytes });
  const snapshot = parsed.value;
  let schemaValid = false;
  try {
    schemaValid = validateSchema(snapshot) === true;
  } catch {
    reject("REGISTRY_SCHEMA_VALIDATION_ERROR");
  }
  if (!schemaValid) reject("REGISTRY_SCHEMA_INVALID");

  if (
    snapshot.registry_id !== expectedRegistryId ||
    snapshot.issuer?.authority_id !== "OURSELF_CAPABILITY_REGISTRY" ||
    snapshot.issuer?.key_id !== expectedKeyId
  ) {
    reject("REGISTRY_IDENTITY_MISMATCH");
  }
  if (!Number.isSafeInteger(snapshot.revision) || snapshot.revision < 1) {
    reject("REGISTRY_REVISION_INVALID");
  }
  if (snapshot.revision < minimumRevision) reject("REGISTRY_ROLLBACK_DETECTED");
  if (previousSnapshotDigest !== undefined &&
      !/^[a-f0-9]{64}$/.test(previousSnapshotDigest)) {
    reject("REGISTRY_PREVIOUS_DIGEST_INVALID");
  }
  if (!Array.isArray(snapshot.entries) || snapshot.entries.length === 0) {
    reject("REGISTRY_ENTRIES_INVALID");
  }

  const verified = verifyEd25519Contract(input, {
    domain: SIGNING_DOMAINS.CAPABILITY_REGISTRY_SNAPSHOT,
    publicKey,
    expectedKeyId,
    maxBytes
  });

  const issuedAt = Date.parse(snapshot.issued_at);
  const expiresAt = Date.parse(snapshot.expires_at);
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || expiresAt <= issuedAt) {
    reject("REGISTRY_VALIDITY_INTERVAL_INVALID");
  }
  if (issuedAt > now + maxClockSkewMs) reject("REGISTRY_ISSUED_IN_FUTURE");
  if (expiresAt <= now) reject("REGISTRY_SNAPSHOT_EXPIRED");
  if (expiresAt - issuedAt > maxSnapshotLifetimeMs) reject("REGISTRY_SNAPSHOT_LIFETIME_EXCEEDED");

  if (snapshot.revision === minimumRevision && minimumRevision > 0) {
    if (previousSnapshotDigest === undefined) reject("REGISTRY_BASELINE_DIGEST_REQUIRED");
    if (verified.canonicalDigest !== previousSnapshotDigest) {
      reject("REGISTRY_REVISION_DIGEST_CONFLICT");
    }
  }

  const recordIds = new Set();
  const capabilityTuples = new Set();
  for (const entry of snapshot.entries) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
        typeof entry.record_id !== "string" || entry.record_id.length === 0 ||
        !entry.source_provenance || typeof entry.source_provenance !== "object" ||
        Array.isArray(entry.source_provenance) ||
        !Array.isArray(entry.allowed_scopes) || entry.allowed_scopes.length === 0 ||
        new Set(entry.allowed_scopes).size !== entry.allowed_scopes.length ||
        typeof entry.record_digest !== "string" ||
        !/^[a-f0-9]{64}$/.test(entry.record_digest)) {
      reject("REGISTRY_ENTRY_SHAPE_INVALID");
    }
    if (recordIds.has(entry.record_id)) reject("REGISTRY_DUPLICATE_RECORD_ID");
    recordIds.add(entry.record_id);

    const tuple = JSON.stringify([
      entry.reality_id,
      entry.node_id,
      entry.capability_id,
      entry.capability_version
    ]);
    if (capabilityTuples.has(tuple)) reject("REGISTRY_DUPLICATE_CAPABILITY_TUPLE");
    capabilityTuples.add(tuple);

    if (
      typeof entry.endpoint_ref !== "string" ||
      !/^urn:ourself:endpoint:[A-Za-z0-9._:-]+$/.test(entry.endpoint_ref)
    ) {
      reject("REGISTRY_ENDPOINT_REFERENCE_INVALID");
    }
    if (typeof entry.admission_required !== "boolean") {
      reject("REGISTRY_ADMISSION_REQUIREMENT_MISSING");
    }

    const validFrom = Date.parse(entry.valid_from);
    const validUntil = Date.parse(entry.valid_until);
    const provenanceVerifiedAt = Date.parse(entry.source_provenance.verified_at);
    if (
      !Number.isFinite(validFrom) ||
      !Number.isFinite(validUntil) ||
      !Number.isFinite(provenanceVerifiedAt) ||
      validUntil <= validFrom
    ) {
      reject("REGISTRY_ENTRY_VALIDITY_INVALID");
    }
    if (provenanceVerifiedAt > issuedAt + maxClockSkewMs) {
      reject("REGISTRY_PROVENANCE_AFTER_SNAPSHOT_ISSUANCE");
    }

    const unsignedRecord = { ...entry };
    delete unsignedRecord.record_digest;
    const computedRecordDigest = createHash("sha256")
      .update(canonicalize(unsignedRecord), "utf8")
      .digest("hex");
    if (computedRecordDigest !== entry.record_digest) {
      reject("REGISTRY_RECORD_DIGEST_MISMATCH");
    }
  }

  const verifiedRegistry = Object.freeze({
    verified: true,
    registryId: snapshot.registry_id,
    revision: snapshot.revision,
    snapshotDigest: verified.canonicalDigest,
    rawDigest: parsed.rawDigest,
    issuedAt: snapshot.issued_at,
    expiresAt: snapshot.expires_at,
    issuerKeyId: expectedKeyId,
    entries: snapshot.entries
  });
  VERIFIED_REGISTRIES.add(verifiedRegistry);
  return verifiedRegistry;
}

export function verifyOsosCapabilityDecision(input, {
  publicKey,
  expectedKeyId,
  validateSchema,
  expectedSubject,
  expectedTarget,
  expectedCapability,