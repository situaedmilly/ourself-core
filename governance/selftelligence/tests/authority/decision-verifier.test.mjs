import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  canonicalJson,
  sha256Canonical,
  publicKeyFingerprint,
  verifyAuthorityDecision
} from '../../src/authority/decision-verifier.mjs';
import { createFileNonceRegistry } from '../../src/authority/file-nonce-registry.mjs';

const NOW = new Date('2026-11-30T15:00:00.000Z');
const NOT_BEFORE = '2026-11-30T14:00:00.000Z';
const EXPIRES = '2026-11-30T16:00:00.000Z';

function signObject(payload, privateKey) {
  return {
    ...payload,
    signature: {
      algorithm: 'Ed25519',
      value: sign(null, Buffer.from(canonicalJson(payload)), privateKey).toString('base64')
    }
  };
}

function rebindDecision(f, trustBundle) {
  const { signature, ...payload } = f.decision;
  payload.issuer = { ...payload.issuer, trust_bundle_digest: sha256Canonical(trustBundle) };
  return signObject(payload, f.issuerPrivateKey);
}

function fixture() {
  const root = generateKeyPairSync('ed25519');
  const issuer = generateKeyPairSync('ed25519');
  const request = {
    request_id: 'request-001',
    principal: { identity: 'principal-1' },
    instance: { identity: 'instance-1' },
    operation: { capability: 'ourself_memory.STORE_MEMORY', operation_id: 'STORE_MEMORY', effect_class: 'READ', reversibility: 'REVERSIBLE' },
    target: { resource_id: 'memory-ledger' },
    jurisdiction: ['CHAMBOXREALITY'],
    purpose: ['SELFAUTHORITY_CONFORMANCE_TEST'],
    constraints: [],
    nonce: 'nonce-001'
  };
  const trustPayload = {
    bundle_id: 'test-bundle-001',
    root_identity: { key_id: 'root-1', identity: 'authority-root' },
    root_verification_material: { algorithm: 'Ed25519', public_key: root.publicKey.export({ type: 'spki', format: 'pem' }), fingerprint: publicKeyFingerprint(root.publicKey) },
    issuer_material: [{ key_id: 'issuer-1', identity: 'authority-issuer', status: 'ACTIVE', validity: { not_before: NOT_BEFORE, expires_at: EXPIRES }, public_key: issuer.publicKey.export({ type: 'spki', format: 'pem' }), public_key_fingerprint: publicKeyFingerprint(issuer.publicKey) }],
    identity_bindings: [{
      principal_identity: 'principal-1',
      instance_identity: 'instance-1',
      status: 'ACTIVE',
      validity: { not_before: NOT_BEFORE, expires_at: EXPIRES }
    }],
    jurisdiction_bindings: [{
      jurisdiction: 'CHAMBOXREALITY',
      status: 'ACTIVE',
      validity: { not_before: NOT_BEFORE, expires_at: EXPIRES }
    }],
    grants: [{
      grant_id: 'grant-1',
      status: 'ACTIVE',
      validity: { not_before: NOT_BEFORE, expires_at: EXPIRES },
      grantee: { identity: 'principal-1' },
      issuer: { identity: 'authority-issuer' },
      jurisdiction: ['CHAMBOXREALITY'],
      conditions: [{ field: 'operation.effect_class', operator: 'EQUALS', value: 'READ' }],
      capabilities: [{
        capability: 'ourself_memory.STORE_MEMORY',
        scope: {
          target: { resource_id: 'memory-ledger' },
          operation_id: 'STORE_MEMORY'
        }
      }]
    }],
    revocation_state: { revoked_grant_ids: [], revoked_key_ids: [], checked_at: NOT_BEFORE, valid_until: EXPIRES },
    validity: { not_before: NOT_BEFORE, expires_at: EXPIRES },
    issued_at: '2026-11-30T14:00:00.000Z'
  };
  const trustBundle = signObject(trustPayload, root.privateKey);
  const decisionPayload = {
    decision_id: 'decision-001',
    request_id: request.request_id,
    request_digest: sha256Canonical(request),
    decision: 'ALLOW',
    grant_ref: 'grant-1',
    principal: request.principal,
    instance: request.instance,
    operation: request.operation,
    target: request.target,
    jurisdiction: request.jurisdiction,
    purpose: request.purpose,
    constraints: request.constraints,
    issued_at: '2026-11-30T14:30:00.000Z',
    validity: { not_before: NOT_BEFORE, expires_at: EXPIRES },
    nonce: request.nonce,
    issuer: { identity: 'authority-issuer', key_id: 'issuer-1', trust_bundle_digest: sha256Canonical(trustBundle) },
    evidence: [{ evidence_id: 'evidence-1' }]
  };
  const decision = signObject(decisionPayload, issuer.privateKey);
  const consumed = new Set();
  const nonceRegistry = {
    async consume({ nonce }) {
      if (consumed.has(nonce)) return false;
      consumed.add(nonce);
      return true;
    }
  };
  return {
    request,
    decision,
    trustBundle,
    rootPublicKey: root.publicKey,
    rootPrivateKey: root.privateKey,
    issuerPrivateKey: issuer.privateKey,
    nonceRegistry,
    options: {
      request,
      decision,
      trustBundle,
      trustedRootPublicKey: root.publicKey,
      trustedRootKeyId: 'root-1',
      nonceRegistry,
      now: NOW
    }
  };
}

test('valid root-signed trust bundle and issuer-signed decision verify for exact scope', async () => {
  const f = fixture();
  const result = await verifyAuthorityDecision(f.options);
  assert.equal(result.authorized, true);
  assert.equal(result.status, 'VERIFIED_SCOPED_DECISION');
  assert.equal(result.execution_authority, 'SCOPED_DECISION_VERIFIED_NOT_EXECUTED');
});

test('verifier uses file nonce custody across verifier instances', async () => {
  const f = fixture();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ourself-verifier-nonce-'));
  try {
    const firstRegistry = createFileNonceRegistry(root);
    const first = await verifyAuthorityDecision({ ...f.options, nonceRegistry: firstRegistry });
    const secondRegistry = createFileNonceRegistry(root);
    const second = await verifyAuthorityDecision({ ...f.options, nonceRegistry: secondRegistry });
    assert.equal(first.authorized, true);
    assert.equal(second.reason, 'NONCE_REPLAY_OR_REGISTRY_FAILURE');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('decision must name the exact trust bundle used for verification', async () => {
  const f = fixture();
  const decision = { ...f.decision, issuer: { ...f.decision.issuer, trust_bundle_digest: 'sha256:wrong' } };
  const result = await verifyAuthorityDecision({ ...f.options, decision });
  assert.equal(result.reason, 'TRUST_BUNDLE_DIGEST_MISMATCH');
});

test('decision request identifier must match the canonical request', async () => {
  const f = fixture();
  const decision = { ...f.decision, request_id: 'different-request' };
  const result = await verifyAuthorityDecision({ ...f.options, decision });
  assert.equal(result.reason, 'REQUEST_ID_MISMATCH');
});

test('decision request digest prevents target substitution', async () => {
  const f = fixture();
  const request = { ...f.request, target: { resource_id: 'different-target' } };
  const result = await verifyAuthorityDecision({ ...f.options, request });
  assert.equal(result.reason, 'REQUEST_DIGEST_MISMATCH');
});

test('tampered trust bundle fails root signature verification', async () => {
  const f = fixture();
  const trustBundle = { ...f.trustBundle, revocation_state: { revoked_grant_ids: ['grant-1'], revoked_key_ids: [] } };
  const result = await verifyAuthorityDecision({ ...f.options, trustBundle });
  assert.equal(result.reason, 'TRUST_BUNDLE_SIGNATURE_INVALID');
});

test('revoked grant is rejected even when the trust bundle is validly re-signed', async () => {
  const f = fixture();
  const { privateKey } = generateKeyPairSync('ed25519');
  const root = generateKeyPairSync('ed25519');
  const issuer = f.trustBundle.issuer_material;
  const payload = {
    ...f.trustBundle,
    signature: undefined
  };
  delete payload.signature;
  payload.root_identity = { key_id: 'root-1', identity: 'authority-root' };
  payload.root_verification_material = { algorithm: 'Ed25519', public_key: root.publicKey.export({ type: 'spki', format: 'pem' }), fingerprint: publicKeyFingerprint(root.publicKey) };
  payload.issuer_material = issuer;
  payload.revocation_state = { revoked_grant_ids: ['grant-1'], revoked_key_ids: [], checked_at: NOT_BEFORE, valid_until: EXPIRES };
  const resigned = signObject(payload, root.privateKey);
  const decision = rebindDecision(f, resigned);
  const result = await verifyAuthorityDecision({
    ...f.options,
    decision,
    trustBundle: resigned,
    trustedRootPublicKey: root.publicKey
  });
  assert.equal(result.reason, 'GRANT_REVOKED');
});

test('replayed nonce is rejected by atomic nonce registry', async () => {
  const f = fixture();
  const first = await verifyAuthorityDecision(f.options);
  const second = await verifyAuthorityDecision(f.options);
  assert.equal(first.authorized, true);
  assert.equal(second.reason, 'NONCE_REPLAY_OR_REGISTRY_FAILURE');
});

test('missing independently pinned root fails closed', async () => {
  const f = fixture();
  const result = await verifyAuthorityDecision({ ...f.options, trustedRootPublicKey: null });
  assert.equal(result.reason, 'INDEPENDENTLY_PINNED_ROOT_REQUIRED');
});

test('identity binding must include principal and instance', async () => {
  const f = fixture();
  const payload = { ...f.trustBundle, signature: undefined };
  delete payload.signature;
  payload.identity_bindings = [];
  const root = generateKeyPairSync('ed25519');
  payload.root_verification_material = { algorithm: 'Ed25519', public_key: root.publicKey.export({ type: 'spki', format: 'pem' }), fingerprint: publicKeyFingerprint(root.publicKey) };
  const resigned = signObject(payload, root.privateKey);
  const decision = rebindDecision(f, resigned);
  const result = await verifyAuthorityDecision({
    ...f.options,
    decision,
    trustBundle: resigned,
    trustedRootPublicKey: root.publicKey
  });
  assert.equal(result.reason, 'PRINCIPAL_OR_INSTANCE_IDENTITY_NOT_BOUND');
});

test('capability without explicit target and operation scope is rejected', async () => {
  const f = fixture();
  const payload = { ...f.trustBundle };
  delete payload.signature;
  payload.grants = payload.grants.map(grant => ({
    ...grant,
    capabilities: ['ourself_memory.STORE_MEMORY']
  }));
  const root = generateKeyPairSync('ed25519');
  payload.root_verification_material = { algorithm: 'Ed25519', public_key: root.publicKey.export({ type: 'spki', format: 'pem' }), fingerprint: publicKeyFingerprint(root.publicKey) };
  const resigned = signObject(payload, root.privateKey);
  const decision = rebindDecision(f, resigned);
  const result = await verifyAuthorityDecision({
    ...f.options,
    decision,
    trustBundle: resigned,
    trustedRootPublicKey: root.publicKey
  });
  assert.equal(result.reason, 'EXPLICIT_OPERATION_AND_TARGET_SCOPE_REQUIRED');
});

test('target must remain inside the delegated capability scope', async () => {
  const f = fixture();
  const payload = { ...f.trustBundle, signature: undefined };
  delete payload.signature;
  payload.grants = payload.grants.map(grant => ({
    ...grant,
    capabilities: [{ capability: 'ourself_memory.STORE_MEMORY', scope: { target: { resource_id: 'other-ledger' }, operation_id: 'STORE_MEMORY' } }]
  }));
  const root = generateKeyPairSync('ed25519');
  payload.root_verification_material = { algorithm: 'Ed25519', public_key: root.publicKey.export({ type: 'spki', format: 'pem' }), fingerprint: publicKeyFingerprint(root.publicKey) };
  const resigned = signObject(payload, root.privateKey);
  const decision = rebindDecision(f, resigned);
  const result = await verifyAuthorityDecision({
    ...f.options,
    decision,
    trustBundle: resigned,
    trustedRootPublicKey: root.publicKey
  });
  assert.equal(result.reason, 'TARGET_OUTSIDE_GRANT_SCOPE');
});


test('pinned root fingerprint must match the signed trust bundle root key', async () => {
  const f = fixture();
  const wrongRoot = generateKeyPairSync('ed25519');
  const result = await verifyAuthorityDecision({ ...f.options, trustedRootPublicKey: wrongRoot.publicKey });
  assert.equal(result.reason, 'TRUST_ROOT_KEY_FINGERPRINT_MISMATCH');
});

test('stale revocation snapshot fails closed', async () => {
  const f = fixture();
  const payload = { ...f.trustBundle };
  delete payload.signature;
  payload.revocation_state = { revoked_grant_ids: [], revoked_key_ids: [], checked_at: '2026-11-30T10:00:00.000Z', valid_until: '2026-11-30T10:30:00.000Z' };
  const resigned = signObject(payload, f.rootPrivateKey);
  const decision = rebindDecision(f, resigned);
  const result = await verifyAuthorityDecision({ ...f.options, trustBundle: resigned, decision });
  assert.equal(result.reason, 'REVOCATION_STATE_STALE');
});

test('missing revocation arrays fail closed', async () => {
  const f = fixture();
  const payload = { ...f.trustBundle };
  delete payload.signature;
  payload.revocation_state = { checked_at: NOT_BEFORE, valid_until: EXPIRES };
  const resigned = signObject(payload, f.rootPrivateKey);
  const decision = rebindDecision(f, resigned);
  const result = await verifyAuthorityDecision({ ...f.options, trustBundle: resigned, decision });
  assert.equal(result.reason, 'REVOCATION_STATE_MALFORMED');
});

test('future-dated signed decision fails closed', async () => {
  const f = fixture();
  const { signature, ...payload } = f.decision;
  payload.issued_at = '2026-11-30T15:30:00.000Z';
  const decision = signObject(payload, f.issuerPrivateKey);
  const result = await verifyAuthorityDecision({ ...f.options, decision });
  assert.equal(result.reason, 'DECISION_ISSUANCE_TIME_INVALID');
});

test('purpose and constraints are bound to the exact request', async () => {
  const f = fixture();
  const { signature, ...payload } = f.decision;
  payload.purpose = ['DIFFERENT_PURPOSE'];
  const decision = signObject(payload, f.issuerPrivateKey);
  const result = await verifyAuthorityDecision({ ...f.options, decision });
  assert.equal(result.reason, 'DECISION_REQUEST_BINDING_MISMATCH');
});

test('canonical JSON rejects sparse arrays, cycles, accessors, symbols, and non-plain objects', () => {
  const sparse = [];
  sparse.length = 1;
  assert.throws(() => canonicalJson(sparse), /SPARSE/);
  const cyclic = {};
  cyclic.self = cyclic;
  assert.throws(() => canonicalJson(cyclic), /CYCLIC/);
  const accessor = Object.defineProperty({}, 'value', { enumerable: true, get() { return 1; } });
  assert.throws(() => canonicalJson(accessor), /ACCESSOR/);
  assert.throws(() => canonicalJson({ [Symbol('x')]: 1 }), /SYMBOL/);
  assert.throws(() => canonicalJson(new Date()), /NON_PLAIN_OBJECT/);
});

test('delegated grant cannot expand parent jurisdiction', async () => {
  const f = fixture();
  const payload = { ...f.trustBundle };
  delete payload.signature;
  payload.grants = [
    {
      grant_id: 'parent-grant', status: 'ACTIVE', validity: { not_before: NOT_BEFORE, expires_at: EXPIRES },
      grantee: { identity: 'authority-issuer' }, issuer: { identity: 'authority-root' },
      jurisdiction: ['CHAMBOXREALITY'],
      conditions: [],
      capabilities: [{ capability: 'ourself_memory.STORE_MEMORY', scope: { target: { resource_id: 'memory-ledger' }, operation_id: 'STORE_MEMORY' } }]
    },
    {
      ...payload.grants[0], grant_id: 'child-grant', parent_grant_id: 'parent-grant',
      jurisdiction: ['CHAMBOXREALITY', 'OUTSIDE-JURISDICTION']
    }
  ];
  const resigned = signObject(payload, f.rootPrivateKey);
  const { signature, ...decisionPayload } = f.decision;
  decisionPayload.grant_ref = 'child-grant';
  decisionPayload.issuer = { ...decisionPayload.issuer, trust_bundle_digest: sha256Canonical(resigned) };
  const decision = signObject(decisionPayload, f.issuerPrivateKey);
  const result = await verifyAuthorityDecision({ ...f.options, trustBundle: resigned, decision });
  assert.equal(result.reason, 'DELEGATION_JURISDICTION_EXPANSION');
});


test('grant policy conditions are evaluated against the request, not merely copied', async () => {
  const f = fixture();
  const payload = { ...f.trustBundle };
  delete payload.signature;
  payload.grants = payload.grants.map(grant => ({ ...grant, conditions: [{ field: 'operation.effect_class', operator: 'EQUALS', value: 'WRITE' }] }));
  const resigned = signObject(payload, f.rootPrivateKey);
  const decision = rebindDecision(f, resigned);
  const result = await verifyAuthorityDecision({ ...f.options, trustBundle: resigned, decision });
  assert.equal(result.reason, 'GRANT_POLICY_CONDITION_FAILED');
});

test('unsupported grant policy fields fail closed', async () => {
  const f = fixture();
  const payload = { ...f.trustBundle };
  delete payload.signature;
  payload.grants = payload.grants.map(grant => ({ ...grant, conditions: [{ field: 'host.root_password', operator: 'EXISTS', value: true }] }));
  const resigned = signObject(payload, f.rootPrivateKey);
  const decision = rebindDecision(f, resigned);
  const result = await verifyAuthorityDecision({ ...f.options, trustBundle: resigned, decision });
  assert.equal(result.reason, 'GRANT_POLICY_FIELD_UNSUPPORTED');
});
