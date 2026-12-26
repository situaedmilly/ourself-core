import { parseStrictJsonBytes } from './capability-registry-v0.1/src/strict-jcs.mjs';
import { verifyPortalAdmissionEnvelope } from './portal-adapter.v0.2.mjs';

export const PORTAL_ADAPTER_VERSION = 'ourself.pipe-portal-runtime-adapter.v0.3-candidate';
export const PORTAL_SIGNATURE_COMPATIBILITY =
  'LEGACY_V0_2_DECISION_ONLY_CANONICAL_JSON_NO_DOMAIN_SEPARATION';

export function decodePortalAdmissionHeaderStrict(value, {
  validateSchema,
  maxEncodedChars = 16_384,
  maxBytes = 12_288
} = {}) {
  if (typeof value !== 'string' || value.length === 0 ||
      !Number.isSafeInteger(maxEncodedChars) || maxEncodedChars < 1 ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 1 ||
      value.length > maxEncodedChars) {
    return { ok: false, reason: 'HEADER_LENGTH_INVALID' };
  }
  if (typeof validateSchema !== 'function') {
    return { ok: false, reason: 'HEADER_SCHEMA_VALIDATOR_REQUIRED' };
  }

  let bytes;
  try {
    bytes = Buffer.from(value, 'base64url');
  } catch {
    return { ok: false, reason: 'HEADER_BASE64URL_INVALID' };
  }
  if (bytes.length === 0 || bytes.length > maxBytes ||
      bytes.toString('base64url') !== value) {
    return { ok: false, reason: 'HEADER_BASE64URL_INVALID' };
  }

  let parsed;
  try {
    parsed = parseStrictJsonBytes(bytes, { maxBytes });
  } catch (error) {
    return {
      ok: false,
      reason: typeof error?.code === 'string' ? error.code : 'HEADER_JSON_INVALID'
    };
  }

  let schemaValid = false;
  try {
    schemaValid = validateSchema(parsed.value) === true;
  } catch {
    return { ok: false, reason: 'HEADER_SCHEMA_VALIDATION_ERROR' };
  }
  if (!schemaValid) return { ok: false, reason: 'HEADER_SCHEMA_INVALID' };
  if (!parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value)) {
    return { ok: false, reason: 'HEADER_ENVELOPE_SHAPE_INVALID' };
  }

  return Object.freeze({
    ok: true,
    envelope: parsed.value,
    rawDigest: parsed.rawDigest,
    parser: 'STRICT_JCS_INPUT_GATE_V1'
  });
}

export function verifyPortalAdmissionHeaderStrict(value, config = {}, options = {}) {
  const { validateSchema, ...verificationOptions } = options;
  const decoded = decodePortalAdmissionHeaderStrict(value, { validateSchema });
  if (!decoded.ok) {
    return {
      allowed: false,
      reasons: ['strict_header:' + decoded.reason],
      decisionId: null,
      decisionDigest: null,
      strictInputVerified: false,
      signatureCompatibility: PORTAL_SIGNATURE_COMPATIBILITY
    };
  }

  const result = verifyPortalAdmissionEnvelope(decoded.envelope, config, verificationOptions);
  return {
    ...result,
    strictInputVerified: true,
    inputRawDigest: decoded.rawDigest,
    parser: decoded.parser,
    signatureCompatibility: PORTAL_SIGNATURE_COMPATIBILITY
  };
}
