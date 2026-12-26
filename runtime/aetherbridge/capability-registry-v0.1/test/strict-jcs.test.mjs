import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import canonicalize from "canonicalize";
import {
  SIGNING_DOMAINS,
  StrictJcsError,
  buildDomainSeparatedSigningBytes,
  canonicalizeSignedContract,
  parseStrictJsonBytes,
  verifyEd25519Contract
} from "../src/strict-jcs.mjs";

function expectCode(fn, code) {
  assert.throws(fn, error => error instanceof StrictJcsError && error.code === code);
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

test("rejects unsupported nested policy-authorization projection", () => {
  const policyDomain = "OURSELF:PIPE-PORTAL-POLICY-AUTHORIZATION:0.1.0" + String.fromCharCode(10);
  expectCode(() => buildDomainSeparatedSigningBytes(policyDomain, "{}"), "SIGNATURE_DOMAIN_UNSUPPORTED");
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