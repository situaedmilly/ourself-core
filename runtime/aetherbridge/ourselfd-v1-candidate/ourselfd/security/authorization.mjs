import { lstat, readFile } from "node:fs/promises";
import { createPublicKey, verify } from "node:crypto";
import path from "node:path";
import { canonicalJson, digestJson, withoutSignature } from "../protocol/canonical.mjs";
import { deny } from "./errors.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEX_SHA256 = /^[0-9a-f]{64}$/;
const SIGNATURE_BASE64URL = /^[A-Za-z0-9_-]{86}$/;
const ENVELOPE_KEYS = [
  "authorization_id",
  "instance_id",
  "issuer",
  "subject",
  "intent",
  "action",
  "capability",
  "parameters_digest",
  "request_digest",
  "policy_version",
  "policy_digest",
  "issued_at",
  "expires_at",
  "nonce",
  "scope",
  "runtime_identity",
  "signature",
  "key_id"
].sort();
const REQUEST_KEYS = ["schema_version", "request_id", "nonce", "intent", "authorization"].sort();
const INTENT_KEYS = ["intent_id", "action", "capability", "parameters"].sort();
const SCOPE_KEYS = ["service", "environment", "instance_id", "capability"].sort();

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value, keys) {
  return isObject(value) && Object.keys(value).sort().join(",") === keys.join(",");
}

export function validateRequest(request) {
  if (
    !hasExactKeys(request, REQUEST_KEYS) ||
    request.schema_version !== 1 ||
    !UUID.test(request.request_id ?? "") ||
    !UUID.test(request.nonce ?? "") ||
    !hasExactKeys(request.intent, INTENT_KEYS) ||
    !UUID.test(request.intent.intent_id ?? "") ||
    typeof request.intent.action !== "string" ||
    request.intent.action.length < 1 ||
    request.intent.action.length > 128 ||
    typeof request.intent.capability !== "string" ||
    request.intent.capability.length < 1 ||
    request.intent.capability.length > 128 ||
    !isObject(request.intent.parameters) ||
    !isObject(request.authorization)
  ) {
    deny("INVALID_REQUEST", 400);
  }
}

export function authorizationRequestDigest(request) {
  return digestJson({
    schema_version: request.schema_version,
    request_id: request.request_id,
    nonce: request.nonce,
    intent: request.intent
  });
}

async function loadIssuerRegistry(stateRoot) {
  const registryPath = path.join(stateRoot, "trust", "issuers.json");
  let registry;
  try {
    const stat = await lstat(registryPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.mode & 0o077) {
      deny("TRUST_REGISTRY_UNSAFE", 503);
    }
    registry = JSON.parse(await readFile(registryPath, "utf8"));
  } catch (error) {
    if (error.code === "TRUST_REGISTRY_UNSAFE") throw error;
    deny("TRUST_REGISTRY_UNAVAILABLE", 503, error.message);
  }
  if (
    !hasExactKeys(registry, ["issuers", "schema_version"]) ||
    registry.schema_version !== 1 ||
    !Array.isArray(registry.issuers)
  ) {
    deny("TRUST_REGISTRY_INVALID", 503);
  }
  const keyIds = new Set();
  for (const entry of registry.issuers) {
    const requiredKeys = [
      "issuer",
      "key_id",
      "algorithm",
      "public_key_pem",
      "enabled",
      "classification",
      "allowed_instances",
      "allowed_capabilities",
      "allowed_subjects"
    ];
    if (
      !hasExactKeys(entry, requiredKeys.sort()) ||
      typeof entry.issuer !== "string" ||
      entry.issuer.length < 1 ||
      entry.issuer.length > 128 ||
      typeof entry.key_id !== "string" ||
      entry.key_id.length < 1 ||
      entry.key_id.length > 128 ||
      entry.algorithm !== "Ed25519" ||
      typeof entry.public_key_pem !== "string" ||
      typeof entry.enabled !== "boolean" ||
      typeof entry.classification !== "string" ||
      !Array.isArray(entry.allowed_instances) ||
      !entry.allowed_instances.every((id) => UUID.test(id)) ||
      new Set(entry.allowed_instances).size !== entry.allowed_instances.length ||
      !Array.isArray(entry.allowed_capabilities) ||
      !entry.allowed_capabilities.every((id) => typeof id === "string" && id.length > 0) ||
      new Set(entry.allowed_capabilities).size !== entry.allowed_capabilities.length ||
      !Array.isArray(entry.allowed_subjects) ||
      !entry.allowed_subjects.every((subject) => typeof subject === "string" && subject.length > 0) ||
      new Set(entry.allowed_subjects).size !== entry.allowed_subjects.length
    ) {
      deny("TRUST_REGISTRY_INVALID", 503);
    }
    const uniqueId = `${entry.issuer}\u0000${entry.key_id}`;
    if (keyIds.has(uniqueId)) deny("TRUST_REGISTRY_INVALID", 503);
    keyIds.add(uniqueId);
  }
  return registry.issuers;
}

export async function verifyAuthorization({
  request,
  instanceId,
  policy,
  policyDigest,
  capability,
  stateRoot,
  callerObservation = null,
  now
}) {
  validateRequest(request);
  const { authorization, intent } = request;

  if (!capability || !policy.capability_ids.includes(intent.capability)) {
    deny("POLICY_DENIED", 403);
  }
  if (
    intent.action !== capability.capability_id ||
    intent.capability !== capability.capability_id
  ) {
    deny("CAPABILITY_MISMATCH", 403);
  }

  if (
    !hasExactKeys(authorization, ENVELOPE_KEYS) ||
    !UUID.test(authorization.authorization_id ?? "") ||
    !UUID.test(authorization.instance_id ?? "") ||
    !UUID.test(authorization.nonce ?? "") ||
    typeof authorization.issuer !== "string" ||
    typeof authorization.subject !== "string" ||
    typeof authorization.key_id !== "string" ||
    typeof authorization.signature !== "string" ||
    authorization.issuer.length < 1 ||
    authorization.issuer.length > 128 ||
    authorization.subject.length < 1 ||
    authorization.subject.length > 128 ||
    authorization.key_id.length < 1 ||
    authorization.key_id.length > 128 ||
    !HEX_SHA256.test(authorization.parameters_digest ?? "") ||
    !HEX_SHA256.test(authorization.request_digest ?? "") ||
    !HEX_SHA256.test(authorization.policy_digest ?? "") ||
    !SIGNATURE_BASE64URL.test(authorization.signature) ||
    !hasExactKeys(authorization.runtime_identity, ["endpoint", "pid", "source_sha256"]) ||
    !Number.isSafeInteger(authorization.runtime_identity.pid) ||
    authorization.runtime_identity.pid < 1 ||
    typeof authorization.runtime_identity.endpoint !== "string" ||
    !HEX_SHA256.test(authorization.runtime_identity.source_sha256 ?? "") ||
    !hasExactKeys(authorization.scope, SCOPE_KEYS) ||
    !canonicalJson(authorization.intent).equals(canonicalJson(intent))
  ) {
    deny("INVALID_AUTHORIZATION", 400);
  }
  if (authorization.nonce !== request.nonce) deny("NONCE_MISMATCH", 403);

  const issuers = await loadIssuerRegistry(stateRoot);
  const matchingIssuers = issuers.filter(
    (entry) =>
      entry.issuer === authorization.issuer &&
      entry.key_id === authorization.key_id &&
      entry.enabled === true &&
      entry.algorithm === "Ed25519" &&
      Array.isArray(entry.allowed_instances) &&
      entry.allowed_instances.includes(instanceId) &&
      Array.isArray(entry.allowed_capabilities) &&
      entry.allowed_capabilities.includes(intent.capability) &&
      Array.isArray(entry.allowed_subjects) &&
      entry.allowed_subjects.includes(authorization.subject)
  );
  if (matchingIssuers.length > 1) deny("TRUST_REGISTRY_INVALID", 503);
  if (matchingIssuers.length === 0) deny("UNAUTHORIZED_ISSUER", 403);
  const [issuerRecord] = matchingIssuers;

  let signatureValid = false;
  try {
    if (
      typeof issuerRecord.public_key_pem !== "string" ||
      !issuerRecord.public_key_pem.includes("-----BEGIN PUBLIC KEY-----")
    ) {
      deny("INVALID_ISSUER_KEY", 503);
    }
    const publicKey = createPublicKey(issuerRecord.public_key_pem);
    if (publicKey.asymmetricKeyType !== "ed25519") deny("INVALID_ISSUER_KEY", 503);
    const signatureBytes = Buffer.from(authorization.signature, "base64url");
    if (
      signatureBytes.byteLength !== 64 ||
      signatureBytes.toString("base64url") !== authorization.signature
    ) {
      deny("INVALID_AUTHORIZATION", 400);
    }
    signatureValid = verify(
      null,
      canonicalJson(withoutSignature(authorization)),
      publicKey,
      signatureBytes
    );
  } catch (error) {
    if (error.code === "INVALID_ISSUER_KEY") throw error;
    if (error.code === "INVALID_AUTHORIZATION") throw error;
    signatureValid = false;
  }
  if (!signatureValid) deny("INVALID_SIGNATURE", 401);

  if (
    authorization.instance_id !== instanceId ||
    authorization.scope.instance_id !== instanceId
  ) {
    deny("INSTANCE_MISMATCH", 403);
  }
  if (callerObservation?.status !== "MATCHED" || callerObservation.client_pid !== authorization.runtime_identity.pid) {
    deny("RUNTIME_IDENTITY_MISMATCH", 403);
  }
  if (authorization.request_digest !== authorizationRequestDigest(request)) {
    deny("REQUEST_BINDING_MISMATCH", 403);
  }
  if (
    authorization.action !== intent.action ||
    authorization.capability !== intent.capability
  ) {
    deny("CAPABILITY_MISMATCH", 403);
  }
  if (authorization.parameters_digest !== digestJson(intent.parameters)) {
    deny("PARAMETER_DIGEST_MISMATCH", 403);
  }
  if (
    authorization.policy_version !== policy.policy_version ||
    authorization.policy_digest !== policyDigest
  ) {
    deny("POLICY_VERSION_MISMATCH", 403);
  }
  if (
    authorization.scope.service !== policy.allowed_scope.service ||
    authorization.scope.environment !== policy.allowed_scope.environment ||
    authorization.scope.capability !== intent.capability
  ) {
    deny("SCOPE_MISMATCH", 403);
  }

  const issuedAt = Date.parse(authorization.issued_at);
  const expiresAt = Date.parse(authorization.expires_at);
  const nowMs = now.getTime();
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt)) {
    deny("INVALID_AUTHORIZATION", 400);
  }
  if (issuedAt > nowMs + policy.max_future_skew_seconds * 1000) {
    deny("INVALID_AUTHORIZATION", 400);
  }
  if (expiresAt <= nowMs) deny("EXPIRED_AUTHORIZATION", 401);
  if (
    expiresAt <= issuedAt ||
    expiresAt - issuedAt > policy.max_authorization_lifetime_seconds * 1000
  ) {
    deny("INVALID_AUTHORIZATION", 400);
  }

  const allowed = capability.allowed_parameters;
  if (
    allowed?.additional_properties !== false ||
    !Array.isArray(allowed.required) ||
    Object.keys(intent.parameters).sort().join(",") !==
      [...allowed.required].sort().join(",") ||
    !UUID.test(intent.parameters.witness_id ?? "")
  ) {
    deny("PARAMETER_MISMATCH", 400);
  }
  if (!capability.observer || !capability.actuator) {
    deny("CAPABILITY_CONFIGURATION_INVALID", 503);
  }
  if (!capability.evidence_requirements?.length || !capability.rollback?.strategy) {
    deny("CAPABILITY_CONFIGURATION_INVALID", 503);
  }
  if (!policy.receipt_contract) deny("MISSING_RECEIPT_CONTRACT", 503);

  return { authorization, intent, issuerRecord };
}