import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto';

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isWellFormedUnicode(value) {
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return false;
    }
  }
  return true;
}

export function canonicalJson(value) {
  const active = new WeakSet();
  function encode(item) {
    if (item === null) return 'null';
    if (typeof item === 'string') {
      if (!isWellFormedUnicode(item)) throw new TypeError('ILL_FORMED_UNICODE');
      return JSON.stringify(item);
    }
    if (typeof item === 'boolean') return item ? 'true' : 'false';
    if (typeof item === 'number') {
      if (!Number.isFinite(item)) throw new TypeError('NON_FINITE_NUMBER');
      return JSON.stringify(item);
    }
    if (typeof item !== 'object') throw new TypeError('NON_JSON_VALUE');
    if (active.has(item)) throw new TypeError('CYCLIC_JSON_VALUE');
    active.add(item);
    try {
      if (Array.isArray(item)) {
        const keys = Object.keys(item);
        if (keys.length !== item.length) throw new TypeError('SPARSE_OR_EXTENDED_ARRAY');
        const values = [];
        for (let index = 0; index < item.length; index += 1) {
          if (!Object.prototype.hasOwnProperty.call(item, index)) throw new TypeError('SPARSE_ARRAY');
          values.push(encode(item[index]));
        }
        return '[' + values.join(',') + ']';
      }
      const prototype = Object.getPrototypeOf(item);
      if (prototype !== Object.prototype && prototype !== null) throw new TypeError('NON_PLAIN_OBJECT');
      if (Object.getOwnPropertySymbols(item).length) throw new TypeError('SYMBOL_KEY_NOT_JSON');
      const keys = Object.keys(item).sort();
      const pairs = [];
      for (const key of keys) {
        if (!isWellFormedUnicode(key)) throw new TypeError('ILL_FORMED_UNICODE_KEY');
        const descriptor = Object.getOwnPropertyDescriptor(item, key);
        if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) {
          throw new TypeError('ACCESSOR_PROPERTY_NOT_JSON');
        }
        pairs.push(JSON.stringify(key) + ':' + encode(descriptor.value));
      }
      return '{' + pairs.join(',') + '}';
    } finally {
      active.delete(item);
    }
  }
  return encode(value);
}

export function publicKeyFingerprint(key) {
  const publicKey = key?.type === 'public' ? key : createPublicKey(key);
  if (publicKey.asymmetricKeyType !== 'ed25519') throw new TypeError('ED25519_PUBLIC_KEY_REQUIRED');
  const der = publicKey.export({ type: 'spki', format: 'der' });
  return createHash('sha256').update(der).digest('hex');
}

export function sha256Canonical(value) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

function unsignedPayload(value) {
  if (!isRecord(value) || !isRecord(value.signature)) throw new TypeError('SIGNED_OBJECT_REQUIRED');
  const { signature, ...payload } = value;
  return payload;
}

function verifyEd25519(value, publicKey) {
  if (value?.signature?.algorithm !== 'Ed25519') return false;
  const payload = unsignedPayload(value);
  const encoded = value.signature.value ?? '';
  if (typeof encoded !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) return false;
  const signature = Buffer.from(encoded, 'base64');
  if (signature.length !== 64 || signature.toString('base64') !== encoded) return false;
  try {
    return verifySignature(null, Buffer.from(canonicalJson(payload)), publicKey, signature);
  } catch {
    return false;
  }
}

function same(a, b) {
  try { return canonicalJson(a) === canonicalJson(b); }
  catch { return false; }
}

function activeAt(validity, nowMs) {
  if (!isRecord(validity)) return false;
  const start = Date.parse(validity.not_before ?? '');
  const end = Date.parse(validity.expires_at ?? '');
  return Number.isFinite(start) && Number.isFinite(end) && nowMs >= start && nowMs < end;
}

function issuedWithinValidity(issuedAt, validity, nowMs) {
  const issued = Date.parse(issuedAt ?? '');
  const start = Date.parse(validity?.not_before ?? '');
  const end = Date.parse(validity?.expires_at ?? '');
  return Number.isFinite(issued) && Number.isFinite(start) &&
    Number.isFinite(end) && issued >= start && issued <= nowMs && issued < end;
}

function policyField(request, field) {
  const paths = {
    "principal.identity": request.principal?.identity,
    "instance.identity": request.instance?.identity,
    "operation.capability": request.operation?.capability,
    "operation.operation_id": request.operation?.operation_id,
    "operation.effect_class": request.operation?.effect_class,
    "operation.reversibility": request.operation?.reversibility,
    "target": request.target,
    "target.resource_id": request.target?.resource_id,
    "jurisdiction": request.jurisdiction,
    "purpose": request.purpose,
    "resource_constraints": request.resource_constraints
  };
  if (!Object.prototype.hasOwnProperty.call(paths, field)) return { supported: false };
  return { supported: true, exists: paths[field] !== undefined, value: paths[field] };
}

function evaluateGrantConditions(conditions, request) {
  if (!Array.isArray(conditions)) return 'GRANT_POLICY_CONDITIONS_MALFORMED';
  for (const condition of conditions) {
    if (!isRecord(condition) || typeof condition.field !== 'string' || typeof condition.operator !== 'string') {
      return 'GRANT_POLICY_CONDITION_MALFORMED';
    }
    const actual = policyField(request, condition.field);
    if (!actual.supported) return 'GRANT_POLICY_FIELD_UNSUPPORTED';
    let passed = false;
    switch (condition.operator) {
      case 'EXISTS': passed = actual.exists === (condition.value !== false); break;
      case 'EQUALS': passed = actual.exists && same(actual.value, condition.value); break;
      case 'NOT_EQUALS': passed = actual.exists && !same(actual.value, condition.value); break;
      case 'IN': passed = actual.exists && Array.isArray(condition.value) && condition.value.some(value => same(actual.value, value)); break;
      case 'CONTAINS': passed = actual.exists && Array.isArray(actual.value) && actual.value.some(value => same(value, condition.value)); break;
      case 'LESS_THAN_OR_EQUAL': passed = actual.exists && typeof actual.value === 'number' && typeof condition.value === 'number' && actual.value <= condition.value; break;
      case 'GREATER_THAN_OR_EQUAL': passed = actual.exists && typeof actual.value === 'number' && typeof condition.value === 'number' && actual.value >= condition.value; break;
      default: return 'GRANT_POLICY_OPERATOR_UNSUPPORTED';
    }
    if (!passed) return 'GRANT_POLICY_CONDITION_FAILED';
  }
  return 'PASS';
}

function delegationChainStatus(grant, grants, nowMs, revokedGrantIds) {
  let current = grant;
  const seen = new Set();
  while (current?.parent_grant_id) {
    if (seen.has(current.grant_id)) return 'DELEGATION_CYCLE';
    seen.add(current.grant_id);
    const parent = grants.find(item => isRecord(item) && item.grant_id === current.parent_grant_id);
    if (!parent) return 'PARENT_GRANT_NOT_FOUND';
    if (revokedGrantIds.includes(parent.grant_id)) return 'PARENT_GRANT_REVOKED';
    if (parent.status !== 'ACTIVE' || !activeAt(parent.validity, nowMs)) return 'PARENT_GRANT_NOT_ACTIVE';
    if (!same(current.issuer?.identity, parent.grantee?.identity)) return 'DELEGATION_ISSUER_NOT_PARENT_GRANTEE';
    if (!Array.isArray(current.jurisdiction) || !Array.isArray(parent.jurisdiction) ||
        !current.jurisdiction.every(value => parent.jurisdiction.includes(value))) {
      return 'DELEGATION_JURISDICTION_EXPANSION';
    }
    const parentCapabilities = Array.isArray(parent.capabilities) ? parent.capabilities : [];
    for (const childCapability of (Array.isArray(current.capabilities) ? current.capabilities : [])) {
      const name = typeof childCapability === 'string' ? childCapability : childCapability?.capability;
      const parentCapability = parentCapabilities.find(item =>
        (typeof item === 'string' ? item : item?.capability) === name
      );
      if (!isRecord(childCapability) || !isRecord(childCapability.scope) ||
          !isRecord(parentCapability) || !isRecord(parentCapability.scope) ||
          !same(childCapability.scope.target, parentCapability.scope.target) ||
          childCapability.scope.operation_id !== parentCapability.scope.operation_id) {
        return 'DELEGATION_CAPABILITY_EXPANSION';
      }
    }
    current = parent;
  }
  return 'VALID';
}

function reject(reason, details = {}) {
  return { authorized: false, status: 'REJECTED', reason, ...details };
}

/**
 * Testable SELFAUTHORITY decision verifier.
 *
 * trustedRootPublicKey and trustedRootKeyId must come from an independently
 * pinned trust source, not from the decision or trust bundle being verified.
 * nonceRegistry.consume must provide atomic, durable one-time consumption.
 *
 * This module is not wired into OURPROCESSORSELF and does not itself grant
 * authority to execute an operation.
 */
export async function verifyAuthorityDecision({
  request,
  decision,
  trustBundle,
  trustedRootPublicKey,
  trustedRootKeyId,
  nonceRegistry,
  now = new Date()
}) {
  if (!isRecord(request) || !isRecord(decision) || !isRecord(trustBundle)) {
    return reject('REQUEST_DECISION_AND_TRUST_BUNDLE_REQUIRED');
  }
  if (!isRecord(request.principal) || !isRecord(request.instance) ||
      !isRecord(request.operation) || !isRecord(request.target) ||
      !Array.isArray(request.jurisdiction) || request.jurisdiction.length === 0 ||
      !Array.isArray(request.purpose) || request.purpose.length === 0 ||
      !Array.isArray(request.constraints) ||
      typeof request.nonce !== 'string' || !request.nonce ||
      typeof request.request_id !== 'string' || !request.request_id) {
    return reject('REQUEST_BINDING_FIELDS_MALFORMED');
  }
  if (!trustedRootPublicKey || !trustedRootKeyId) {
    return reject('INDEPENDENTLY_PINNED_ROOT_REQUIRED');
  }
  if (!nonceRegistry || typeof nonceRegistry.consume !== 'function') {
    return reject('DURABLE_NONCE_REGISTRY_REQUIRED');
  }

  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  if (!Number.isFinite(nowMs)) return reject('INVALID_VERIFICATION_TIME');

  if (trustBundle.root_identity?.key_id !== trustedRootKeyId) {
    return reject('TRUST_ROOT_ID_MISMATCH');
  }
  const rootMaterial = trustBundle.root_verification_material;
  if (!isRecord(rootMaterial) || rootMaterial.algorithm !== 'Ed25519' || !rootMaterial.public_key) {
    return reject('TRUST_ROOT_VERIFICATION_MATERIAL_MISSING');
  }
  try {
    const pinnedFingerprint = publicKeyFingerprint(trustedRootPublicKey);
    if (rootMaterial.fingerprint !== pinnedFingerprint ||
        publicKeyFingerprint(rootMaterial.public_key) !== pinnedFingerprint) {
      return reject('TRUST_ROOT_KEY_FINGERPRINT_MISMATCH');
    }
  } catch {
    return reject('TRUST_ROOT_KEY_MATERIAL_INVALID');
  }
  if (!activeAt(trustBundle.validity, nowMs)) {
    return reject('TRUST_BUNDLE_OUTSIDE_VALIDITY');
  }
  if (!issuedWithinValidity(trustBundle.issued_at, trustBundle.validity, nowMs)) {
    return reject('TRUST_BUNDLE_ISSUANCE_TIME_INVALID');
  }
  if (!verifyEd25519(trustBundle, trustedRootPublicKey)) {
    return reject('TRUST_BUNDLE_SIGNATURE_INVALID');
  }

  const requestDigest = sha256Canonical(request);
  if (decision.request_id !== request.request_id) return reject('REQUEST_ID_MISMATCH');
  if (decision.request_digest !== requestDigest) {
    return reject('REQUEST_DIGEST_MISMATCH');
  }
  for (const field of ['principal', 'instance', 'operation', 'target', 'jurisdiction', 'purpose', 'constraints']) {
    if (!same(decision[field], request[field])) {
      return reject('DECISION_REQUEST_BINDING_MISMATCH', { field });
    }
  }
  if (decision.decision !== 'ALLOW') {
    return reject('DECISION_NOT_ALLOW');
  }
  if (decision.nonce !== request.nonce) return reject('DECISION_NONCE_REQUEST_MISMATCH');
  if (!activeAt(decision.validity, nowMs)) {
    return reject('DECISION_OUTSIDE_VALIDITY');
  }
  if (!issuedWithinValidity(decision.issued_at, decision.validity, nowMs)) {
    return reject('DECISION_ISSUANCE_TIME_INVALID');
  }
  if (typeof decision.nonce !== 'string' || !decision.nonce) {
    return reject('DECISION_NONCE_MISSING');
  }

  const revocationState = trustBundle.revocation_state;
  if (!isRecord(revocationState) ||
      !Array.isArray(revocationState.revoked_grant_ids) ||
      !Array.isArray(revocationState.revoked_key_ids)) {
    return reject('REVOCATION_STATE_MALFORMED');
  }
  if (!activeAt({ not_before: revocationState.checked_at, expires_at: revocationState.valid_until }, nowMs)) {
    return reject('REVOCATION_STATE_STALE');
  }
  const revokedGrants = revocationState.revoked_grant_ids;
  const revokedKeys = revocationState.revoked_key_ids;
  if (revokedKeys.includes(decision.issuer?.key_id)) {
    return reject('ISSUER_KEY_REVOKED');
  }

  const identityBindings = Array.isArray(trustBundle.identity_bindings) ? trustBundle.identity_bindings : [];
  const identityBound = identityBindings.some(binding =>
    isRecord(binding) && binding.status === 'ACTIVE' &&
    same(binding.principal_identity, request.principal?.identity) &&
    same(binding.instance_identity, request.instance?.identity) &&
    activeAt(binding.validity, nowMs)
  );
  if (!identityBound) return reject('PRINCIPAL_OR_INSTANCE_IDENTITY_NOT_BOUND');

  const jurisdictionBindings = Array.isArray(trustBundle.jurisdiction_bindings) ? trustBundle.jurisdiction_bindings : [];
  for (const jurisdiction of request.jurisdiction ?? []) {
    const bound = jurisdictionBindings.some(binding =>
      isRecord(binding) && binding.status === 'ACTIVE' &&
      binding.jurisdiction === jurisdiction &&
      activeAt(binding.validity, nowMs)
    );
    if (!bound) return reject('JURISDICTION_NOT_BOUND', { jurisdiction });
  }

  if (decision.issuer?.trust_bundle_digest !== sha256Canonical(trustBundle)) {
    return reject('TRUST_BUNDLE_DIGEST_MISMATCH');
  }

  const issuerMaterial = Array.isArray(trustBundle.issuer_material) ? trustBundle.issuer_material : [];
  const issuer = issuerMaterial.find(item => isRecord(item) &&
    item.key_id === decision.issuer?.key_id &&
    same(item.identity, decision.issuer?.identity)
  );
  if (!issuer?.public_key) return reject('ISSUER_KEY_NOT_IN_TRUST_BUNDLE');
  if (issuer.status !== 'ACTIVE' || !activeAt(issuer.validity, nowMs)) return reject('ISSUER_KEY_NOT_ACTIVE');
  try {
    if (issuer.public_key_fingerprint !== publicKeyFingerprint(issuer.public_key)) {
      return reject('ISSUER_KEY_FINGERPRINT_MISMATCH');
    }
  } catch {
    return reject('ISSUER_KEY_MATERIAL_INVALID');
  }
  if (!verifyEd25519(decision, issuer.public_key)) {
    return reject('DECISION_SIGNATURE_INVALID');
  }

  const grants = Array.isArray(trustBundle.grants) ? trustBundle.grants : [];
  const grant = grants.find(item => isRecord(item) && item.grant_id === decision.grant_ref);
  if (!grant) return reject('GRANT_NOT_FOUND');
  if (revokedGrants.includes(grant.grant_id)) return reject('GRANT_REVOKED');
  if (grant.status !== 'ACTIVE' || !activeAt(grant.validity, nowMs)) {
    return reject('GRANT_NOT_ACTIVE');
  }
  const delegationStatus = delegationChainStatus(grant, grants, nowMs, revokedGrants);
  if (delegationStatus !== 'VALID') return reject(delegationStatus);
  const policyStatus = evaluateGrantConditions(grant.conditions, request);
  if (policyStatus !== 'PASS') return reject(policyStatus);
  if (!same(grant.grantee?.identity, request.principal?.identity)) {
    return reject('GRANTEE_IDENTITY_MISMATCH');
  }
  const grantCapabilities = Array.isArray(grant.capabilities) ? grant.capabilities : [];
  const capabilityGrant = grantCapabilities.find(item =>
    (typeof item === 'string' ? item : item?.capability) === request.operation?.capability
  );
  if (!capabilityGrant) return reject('CAPABILITY_OUTSIDE_GRANT');
  if (!isRecord(capabilityGrant) || !isRecord(capabilityGrant.scope) ||
      capabilityGrant.scope.target === undefined ||
      capabilityGrant.scope.operation_id === undefined) {
    return reject('EXPLICIT_OPERATION_AND_TARGET_SCOPE_REQUIRED');
  }
  if (!same(capabilityGrant.scope.target, request.target)) {
    return reject('TARGET_OUTSIDE_GRANT_SCOPE');
  }
  if (capabilityGrant.scope.operation_id !== request.operation?.operation_id) {
    return reject('OPERATION_OUTSIDE_GRANT_SCOPE');
  }
  const grantedJurisdictions = grant.jurisdiction ?? [];
  if (!Array.isArray(grantedJurisdictions) ||
      !request.jurisdiction.every(item => grantedJurisdictions.includes(item))) {
    return reject('JURISDICTION_OUTSIDE_GRANT');
  }
  if (!same(decision.issuer?.identity, grant.issuer?.identity)) {
    return reject('GRANT_ISSUER_MISMATCH');
  }

  let consumed;
  try {
    consumed = await nonceRegistry.consume({
      nonce: decision.nonce,
      requestDigest,
      expiresAt: decision.validity.expires_at
    });
  } catch {
    return reject('NONCE_REGISTRY_ERROR');
  }
  if (consumed !== true) return reject('NONCE_REPLAY_OR_REGISTRY_FAILURE');

  return {
    authorized: true,
    status: 'VERIFIED_SCOPED_DECISION',
    decision_id: decision.decision_id,
    grant_ref: grant.grant_id,
    request_digest: requestDigest,
    capability: request.operation.capability,
    target: request.target,
    jurisdiction: request.jurisdiction,
    verified_at: new Date(nowMs).toISOString(),
    execution_authority: 'SCOPED_DECISION_VERIFIED_NOT_EXECUTED'
  };
}
