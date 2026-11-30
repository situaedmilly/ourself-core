import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  evaluateResearchIntake,
  createResearchReceipt,
  writeResearchReceipt
} from '../../src/researchself/research-intake-runner.mjs';

const validRecord = {
  research_id: 'TEST-RESEARCH',
  title: 'Test research intake',
  sources: [{ source_id: 'SRC-1', source_type: 'USER_SUPPLIED_RESEARCH_SYNTHESIS' }, { source_id: 'SRC-2', source_type: 'USER_SUPPLIED_RESEARCH_SYNTHESIS' }],
  claims: [{ claim_id: 'CL-1', source_refs: ['SRC-1', 'SRC-2'], evidence_assessment: { tier: 'TEST', basis: 'Test basis', limitations: 'Test limits' } }],
  syntheses: [{ synthesis_id: 'SYN-1' }],
  safety_considerations: ['Preserve uncertainty']
};

test('valid research intake resolves all claim-to-source references', () => {
  const result = evaluateResearchIntake(validRecord);
  assert.equal(result.integrity, 'PASS');
  assert.equal(result.status, 'INTAKE_INTEGRITY_VALIDATED_NOT_FACTUALLY_ADMITTED');
  assert.equal(result.counts.sources, 2);
  assert.deepEqual(result.unresolved_source_references, []);
});

test('missing source reference is rejected', () => {
  const record = structuredClone(validRecord);
  record.claims[0].source_refs.push('SRC-MISSING');
  const result = evaluateResearchIntake(record);
  assert.equal(result.integrity, 'FAIL');
  assert.ok(result.errors.includes('UNRESOLVED_SOURCE_REFERENCES'));
});

test('duplicate source and claim identifiers are rejected', () => {
  const record = structuredClone(validRecord);
  record.sources.push({ source_id: 'SRC-1' });
  record.claims.push({ claim_id: 'CL-1', source_refs: ['SRC-1'] });
  const result = evaluateResearchIntake(record);
  assert.ok(result.errors.includes('DUPLICATE_SOURCE_IDS'));
  assert.ok(result.errors.includes('DUPLICATE_CLAIM_IDS'));
});

test('claims without provenance and safety considerations are rejected', () => {
  const record = structuredClone(validRecord);
  record.claims[0].source_refs = [];
  record.safety_considerations = [];
  const result = evaluateResearchIntake(record);
  assert.ok(result.errors.includes('CLAIM_WITHOUT_ID_OR_SOURCE_REFERENCES'));
  assert.ok(result.errors.includes('SAFETY_CONSIDERATIONS_REQUIRED'));
});

test('receipt binds source digest and writes append-only without overwrite', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'thirdeye-intake-'));
  try {
    const raw = JSON.stringify(validRecord);
    const receipt = createResearchReceipt(validRecord, raw, '2026-11-30T15:00:00.000Z');
    const first = writeResearchReceipt(receipt, root);
    assert.equal(fs.existsSync(first), true);
    assert.throws(() => writeResearchReceipt(receipt, root), /EEXIST/);
    const saved = JSON.parse(fs.readFileSync(first, 'utf8'));
    assert.equal(saved.source_digest, receipt.source_digest);
    assert.equal(saved.evaluation.integrity, 'PASS');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('external sources require recorded URLs and review status', () => {
  const record = structuredClone(validRecord);
  record.sources[0] = { source_id: 'SRC-1', source_type: 'META_ANALYSIS' };
  const result = evaluateResearchIntake(record);
  assert.ok(result.errors.includes('EXTERNAL_SOURCE_LOCATOR_UNRESOLVED'));
  assert.ok(result.errors.includes('EXTERNAL_SOURCE_VERIFICATION_STATUS_MISSING'));
});

test('empirical claims require a recorded evidence assessment', () => {
  const record = structuredClone(validRecord);
  delete record.claims[0].evidence_assessment;
  const result = evaluateResearchIntake(record);
  assert.ok(result.errors.includes('CLAIM_EVIDENCE_ASSESSMENT_MISSING'));
});
