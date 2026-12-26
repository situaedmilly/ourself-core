import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { canonicalDecisionBytes } from '../../portal-adapter.v0.2.mjs';
import {
  PORTAL_SIGNATURE_COMPATIBILITY,
  decodePortalAdmissionHeaderStrict,
  verifyPortalAdmissionHeaderStrict
} from '../../portal-adapter.v0.3-candidate.mjs';

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
const schema = JSON.parse(fs.readFileSync(
  new URL('./contracts/PORTAL-ADMISSION-ENVELOPE-V0.2.schema.json', import.meta.url),
  'utf8'
));
const validateEnvelope = ajv.compile(schema);
const tempDirs = new Set();
after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

function makeFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ourself-portal-v03-candidate-'));
  tempDirs.add(dir);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyFile = path.join(dir, 'trusted-portal-signer.pem');
  const revocationsFile = path.join(dir, 'revocations.json');
  const hardwareRegistryFile = path.join(dir, 'hardware.json');
  const ecosystemRealitiesFile = path.join(dir, 'realities.json');
  const identityBindingsFile = path.join(dir, 'bindings.json');
  const jurisdictionRegistryFile = path.join(dir, 'jurisdictions.json');

  fs.writeFileSync(publicKeyFile, publicKey.export({ type: 'spki', format: 'pem' }), { mode: 0o600 });
  fs.writeFileSync(revocationsFile, JSON.stringify({
    schema_version: 'ourself.portal-revocations.v1',
    revoked_decision_ids: []
  }), { mode: 0o600 });
  fs.writeFileSync(hardwareRegistryFile, JSON.stringify({
    schema: 'ourself.hardware.instances.v0.1',
    physical_substrates: [
      { instance_id: 'HW-TEST-SOURCE', identity_status: 'BOUND', identity_attestation_ref: 'attestation://source', identity_verification_method: 'SYNTHETIC_TEST', evidence_refs: ['evidence://source'] },
      { instance_id: 'HW-TEST-TARGET', identity_status: 'BOUND', identity_attestation_ref: 'attestation://target', identity_verification_method: 'SYNTHETIC_TEST', evidence_refs: ['evidence://target'] }
    ]
  }), { mode: 0o600 });
  fs.writeFileSync(ecosystemRealitiesFile, JSON.stringify({
    schema: 'ourself.hardware.ecosystem-realities.v0.1',
    realities: []
  }), { mode: 0o600 });
  fs.writeFileSync(identityBindingsFile, JSON.stringify({
    schema: 'ourself.hardware.identity-bindings.v0.1',
    bindings: []
  }), { mode: 0o600 });
  fs.writeFileSync(jurisdictionRegistryFile, JSON.stringify({
    schema: 'ourself.hardware.jurisdictions.v0.1',
    jurisdictions: [
      { subject_id: 'HW-TEST-SOURCE', authority_status: 'VERIFIED', verification_method: 'SYNTHETIC_TEST', certifier_identity_ref: 'OURSELF:TEST-CERTIFIER', evidence_refs: ['evidence://jurisdiction/source'] },
      { subject_id: 'HW-TEST-TARGET', authority_status: 'VERIFIED', verification_method: 'SYNTHETIC_TEST', certifier_identity_ref: 'OURSELF:TEST-CERTIFIER', evidence_refs: ['evidence://jurisdiction/target'] }
    ]
  }), { mode: 0o600 });

  const config = {
    publicKeyFile,
    trustedKeyId: 'test-key-01',
    trustedSignerIdentityRef: 'OURSELF:PORTAL-SIGNER:TEST',
    expectedSourceIdentityRef: 'HW-TEST-SOURCE',
    expectedTargetIdentityRef: 'HW-TEST-TARGET',
    authorityGrantRef: 'AUTHORITY-GRANT-TEST-001',
    allowedSignerCapabilities: ['inference.chat.completions'],
    bundleVerified: true,
    hardwareRegistryFile,
    ecosystemRealitiesFile,
    identityBindingsFile,
    jurisdictionRegistryFile,
    revocationsFile
  };
  const now = Date.now();
  const decision = {
    decision_id: 'decision-test-001',
    source_identity_ref: config.expectedSourceIdentityRef,
    target_identity_ref: config.expectedTargetIdentityRef,
    decision: 'ADMIT',
    admitted_capabilities: ['inference.chat.completions'],
    policy_version: 'OURSELF-PORTAL-POLICY-v0.1',
    issued_at: new Date(now - 1000).toISOString(),
    expires_at: new Date(now + 60_000).toISOString(),
    authority_grant_ref: 'AUTHORITY-GRANT-TEST-001',
    evidence_refs: ['evidence://identity/source', 'evidence://identity/target']
  };
  const signature = crypto.sign(null, canonicalDecisionBytes(decision), privateKey).toString('base64');
  const envelope = {
    decision,
    signer: {
      algorithm: 'Ed25519',
      key_id: config.trustedKeyId,
      identity_ref: config.trustedSignerIdentityRef
    },
    signature: { encoding: 'base64', value: signature }
  };
  return {
    dir,
    config,
    decision,
    envelope,
    header: Buffer.from(JSON.stringify(envelope), 'utf8').toString('base64url')
  };
}

test('strict v0.3 candidate decoder accepts a valid legacy v0.2 envelope shape', () => {
  const fixture = makeFixture();
  const decoded = decodePortalAdmissionHeaderStrict(fixture.header, {
    validateSchema: validateEnvelope
  });
  assert.equal(decoded.ok, true);
  assert.equal(decoded.envelope.decision.decision_id, fixture.decision.decision_id);
  assert.equal(Object.isFrozen(decoded.envelope), true);
  assert.equal(PORTAL_SIGNATURE_COMPATIBILITY, 'LEGACY_V0_2_DECISION_ONLY_CANONICAL_JSON_NO_DOMAIN_SEPARATION');
});

test('strict v0.3 candidate rejects duplicate JSON members before legacy verification', () => {
  const fixture = makeFixture();
  const raw = JSON.stringify(fixture.envelope).replace(
    '"decision_id":"decision-test-001"',
    '"decision_id":"decision-test-001","decision_id":"shadow-decision"'
  );
  const decoded = decodePortalAdmissionHeaderStrict(Buffer.from(raw).toString('base64url'), {
    validateSchema: validateEnvelope
  });
  assert.equal(decoded.ok, false);
  assert.equal(decoded.reason, 'DUPLICATE_JSON_MEMBER');

  const nestedDuplicate = JSON.stringify(fixture.envelope).replace(
    '"key_id":"test-key-01"',
    '"key_id":"test-key-01","key_id":"shadow-key"'
  );
  const nested = decodePortalAdmissionHeaderStrict(Buffer.from(nestedDuplicate).toString('base64url'), {
    validateSchema: validateEnvelope
  });
  assert.equal(nested.ok, false);
  assert.equal(nested.reason, 'DUPLICATE_JSON_MEMBER');
});

test('strict v0.3 candidate rejects invalid UTF-8, BOM, and noncanonical base64url', () => {
  const fixture = makeFixture();
  const invalidUtf8 = Buffer.from([0xff, 0xfe, 0xfd]).toString('base64url');
  const bom = Buffer.from('\uFEFF{}', 'utf8').toString('base64url');
  assert.equal(decodePortalAdmissionHeaderStrict(invalidUtf8, { validateSchema: validateEnvelope }).ok, false);
  assert.equal(decodePortalAdmissionHeaderStrict(bom, { validateSchema: validateEnvelope }).ok, false);
  assert.equal(decodePortalAdmissionHeaderStrict(fixture.header + '=', { validateSchema: validateEnvelope }).ok, false);
});

test('strict v0.3 candidate enforces encoded-size and schema boundaries', () => {
  const fixture = makeFixture();
  assert.equal(decodePortalAdmissionHeaderStrict('x'.repeat(17_000), {
    validateSchema: validateEnvelope
  }).reason, 'HEADER_LENGTH_INVALID');
  assert.equal(decodePortalAdmissionHeaderStrict(fixture.header, {}).reason, 'HEADER_SCHEMA_VALIDATOR_REQUIRED');

  const invalid = structuredClone(fixture.envelope);
  delete invalid.decision.authority_grant_ref;
  const decoded = decodePortalAdmissionHeaderStrict(
    Buffer.from(JSON.stringify(invalid)).toString('base64url'),
    { validateSchema: validateEnvelope }
  );
  assert.equal(decoded.ok, false);
  assert.equal(decoded.reason, 'HEADER_SCHEMA_INVALID');
});

test('strict v0.3 candidate delegates to v0.2 verification without changing trust policy', () => {
  const fixture = makeFixture();
  const result = verifyPortalAdmissionHeaderStrict(fixture.header, fixture.config, {
    requiredCapability: 'inference.chat.completions',
    nowMs: Date.now(),
    validateSchema: validateEnvelope
  });
  assert.equal(result.allowed, true);
  assert.equal(result.strictInputVerified, true);
  assert.equal(result.signatureCompatibility, PORTAL_SIGNATURE_COMPATIBILITY);
  assert.equal(result.decisionId, fixture.decision.decision_id);
});

test('strict v0.3 candidate never converts an unconfigured trust context into admission', () => {
  const fixture = makeFixture();
  const result = verifyPortalAdmissionHeaderStrict(fixture.header, {}, {
    requiredCapability: 'inference.chat.completions',
    nowMs: Date.now(),
    validateSchema: validateEnvelope
  });
  assert.equal(result.allowed, false);
  assert.ok(result.reasons.includes('inputselftrustself_bundle_unverified'));
});