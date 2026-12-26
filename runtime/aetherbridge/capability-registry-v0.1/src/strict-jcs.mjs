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

export function verifyEd25519Contract(input, {
  domain,
  publicKey,
  signatureMember = "signature",
  maxBytes = 1_048_576
}) {
  const contract = canonicalizeSignedContract(input, { signatureMember, maxBytes });
  const algorithm = contract.signature.algorithm ?? contract.value.verifier?.algorithm;
  if (algorithm !== "EdDSA") reject("SIGNATURE_ALGORITHM_UNSUPPORTED");

  const encoding = contract.signature.encoding ?? "base64";
  if (encoding !== "base64") reject("SIGNATURE_ENCODING_UNSUPPORTED");
  const encodedSignature = contract.signature.value;
  if (typeof encodedSignature !== "string" || encodedSignature.length === 0) reject("SIGNATURE_VALUE_INVALID");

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

  const signingBytes = buildDomainSeparatedSigningBytes(domain, contract.canonicalUnsigned);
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
    canonicalObject: contract.value,
    canonicalUnsigned: contract.canonicalUnsigned,
    canonicalDigest: contract.canonicalDigest,
    rawDigest: contract.rawDigest
  });
}