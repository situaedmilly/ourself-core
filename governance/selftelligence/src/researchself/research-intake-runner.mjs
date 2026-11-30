import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

function duplicateValues(values) {
  const seen = new Set();
  const duplicates = new Set();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates].sort();
}

export function evaluateResearchIntake(record) {
  const errors = [];
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return { status: 'REJECTED', errors: ['RESEARCH_RECORD_MUST_BE_OBJECT'] };
  }
  if (typeof record.research_id !== 'string' || !record.research_id) errors.push('RESEARCH_ID_MISSING');
  if (typeof record.title !== 'string' || !record.title) errors.push('RESEARCH_TITLE_MISSING');
  if (!Array.isArray(record.sources) || !Array.isArray(record.claims)) {
    return { status: 'REJECTED', errors: [...errors, 'SOURCES_AND_CLAIMS_ARRAYS_REQUIRED'] };
  }

  const sourceIds = record.sources.map(source => source?.source_id).filter(value => typeof value === 'string');
  const claimIds = record.claims.map(claim => claim?.claim_id).filter(value => typeof value === 'string');
  const duplicateSourceIds = duplicateValues(sourceIds);
  const duplicateClaimIds = duplicateValues(claimIds);
  if (duplicateSourceIds.length) errors.push('DUPLICATE_SOURCE_IDS');
  if (duplicateClaimIds.length) errors.push('DUPLICATE_CLAIM_IDS');

  const sourceIdSet = new Set(sourceIds);
  const externalSources = record.sources.filter(source => source?.source_type !== 'USER_SUPPLIED_RESEARCH_SYNTHESIS');
  const unresolvedLocators = externalSources.filter(source => {
    if (typeof source?.url !== 'string') return true;
    try { const url = new URL(source.url); return !['http:', 'https:'].includes(url.protocol); }
    catch { return true; }
  }).map(source => source?.source_id ?? 'UNKNOWN_SOURCE');
  const unverifiedExternalSources = externalSources.filter(source =>
    typeof source?.verification_status !== 'string' ||
    !['PUBLISHER_METADATA_REVIEWED_NOT_FULL_TEXT','PUBMED_ABSTRACT_REVIEWED','PUBMED_ABSTRACT_AND_PUBLICATION_BIAS_RESULTS_REVIEWED','PUBMED_ABSTRACT_AND_HETEROGENEITY_RESULTS_REVIEWED','REFERENCE_ENTRY_REVIEWED'].includes(source.verification_status)
  ).map(source => source?.source_id ?? 'UNKNOWN_SOURCE');
  if (unresolvedLocators.length) errors.push('EXTERNAL_SOURCE_LOCATOR_UNRESOLVED');
  if (unverifiedExternalSources.length) errors.push('EXTERNAL_SOURCE_VERIFICATION_STATUS_MISSING');
  const claimsWithoutAssessments = record.claims.filter(claim =>
    !claim?.evidence_assessment || typeof claim.evidence_assessment.tier !== 'string' ||
    typeof claim.evidence_assessment.basis !== 'string' ||
    typeof claim.evidence_assessment.limitations !== 'string'
  ).map(claim => claim?.claim_id ?? 'UNKNOWN_CLAIM');
  if (claimsWithoutAssessments.length) errors.push('CLAIM_EVIDENCE_ASSESSMENT_MISSING');
  const unresolvedReferences = [];
  for (const claim of record.claims) {
    if (!claim || typeof claim.claim_id !== 'string' || !Array.isArray(claim.source_refs) || claim.source_refs.length === 0) {
      errors.push('CLAIM_WITHOUT_ID_OR_SOURCE_REFERENCES');
      continue;
    }
    for (const sourceRef of claim.source_refs) {
      if (!sourceIdSet.has(sourceRef)) unresolvedReferences.push({ claim_id: claim.claim_id, source_ref: sourceRef });
    }
  }
  if (unresolvedReferences.length) errors.push('UNRESOLVED_SOURCE_REFERENCES');
  if (!Array.isArray(record.syntheses)) errors.push('SYNTHESIS_ARRAY_REQUIRED');
  if (!Array.isArray(record.safety_considerations) || record.safety_considerations.length === 0) {
    errors.push('SAFETY_CONSIDERATIONS_REQUIRED');
  }

  const result = {
    research_id: record.research_id ?? null,
    title: record.title ?? null,
    status: errors.length ? 'REJECTED' : 'INTAKE_INTEGRITY_VALIDATED_NOT_FACTUALLY_ADMITTED',
    integrity: errors.length ? 'FAIL' : 'PASS',
    counts: {
      sources: record.sources.length,
      claims: record.claims.length,
      syntheses: Array.isArray(record.syntheses) ? record.syntheses.length : 0,
      safety_considerations: Array.isArray(record.safety_considerations) ? record.safety_considerations.length : 0
    },
    duplicate_source_ids: duplicateSourceIds,
    duplicate_claim_ids: duplicateClaimIds,
    unresolved_source_references: unresolvedReferences,
    unresolved_external_source_locators: unresolvedLocators,
    unverified_external_sources: unverifiedExternalSources,
    claims_without_evidence_assessment: claimsWithoutAssessments,
    errors,
    boundaries: {
      source_locator_resolution: unresolvedLocators.length ? 'INCOMPLETE' : 'URLS_RECORDED_FOR_ALL_EXTERNAL_SOURCES',
      external_source_verification: unverifiedExternalSources.length ? 'INCOMPLETE' : 'PUBLISHER_METADATA_AND_ABSTRACT_LEVEL_REVIEWED',
      claim_level_fact_check: claimsWithoutAssessments.length ? 'INCOMPLETE' : 'CLAIM_LEVEL_EVIDENCE_ASSESSMENTS_RECORDED_NOT_FULL_TEXT_REVIEW',
      scientific_admission: 'NOT_PERFORMED',
      metaphysical_interpretations: 'KEPT_SEPARATE_FROM_EMPIRICAL_CLAIMS',
      canonical_admission: 'NOT_PERFORMED'
    }
  };
  return result;
}

export function createResearchReceipt(record, rawSource, observedAt = new Date().toISOString()) {
  const evaluation = evaluateResearchIntake(record);
  return {
    receipt_id: `THIRDEYE-INTAKE-${record?.research_id ?? 'UNKNOWN'}-${randomUUID()}`,
    observed_at: observedAt,
    source_digest: digest(rawSource),
    evaluation_digest: digest(JSON.stringify(evaluation)),
    evaluation,
    authority: 'LOCAL_INTEGRITY_EVALUATION_ONLY',
    execution: 'NO_EXTERNAL_EFFECTS'
  };
}

export function writeResearchReceipt(receipt, directory) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const safeId = receipt.receipt_id.replace(/[^A-Za-z0-9._-]/g, '_');
  const target = path.join(directory, safeId + '.json');
  const fd = fs.openSync(target, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY, 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(receipt, null, 2) + '\n');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  return target;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const sourcePath = path.resolve(process.argv[2] ?? 'governance/selftelligence/instances/THIRDEYE-001-BREAKING-THE-HABIT-OF-BEING-YOURSELF.json');
  const raw = fs.readFileSync(sourcePath, 'utf8');
  const record = JSON.parse(raw);
  const receipt = createResearchReceipt(record, raw);
  if (receipt.evaluation.integrity !== 'PASS') {
    process.stdout.write(JSON.stringify(receipt, null, 2) + '\n');
    process.exitCode = 1;
  } else {
    const outputDirectory = path.resolve('governance/selftelligence/receipts');
    const receiptPath = writeResearchReceipt(receipt, outputDirectory);
    process.stdout.write(JSON.stringify({ ...receipt, receipt_path: receiptPath }, null, 2) + '\n');
  }
}
