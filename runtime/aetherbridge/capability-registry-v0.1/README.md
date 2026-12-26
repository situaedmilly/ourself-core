# PIPE|PORTAL JCS Input Gate — Reference Candidate

**Version:** 0.1.0  
**Status:** ISOLATED REFERENCE IMPLEMENTATION / NOT INTEGRATED  
**Node.js:** 22 or newer

This package is an isolated reference implementation for strict raw-JSON handling, RFC 8785 canonicalization, and Ed25519 verification with an externally supplied trusted public key.

It is not connected to the live PIPE|PORTAL process and is not an authority issuer, trust-anchor manager, registry host, admission service, capability resolver, dispatcher, or BOOTWITNESS.

## Install and test

Use the committed lockfile:

```sh
npm ci
npm test
```

## Module surface

- `parseStrictJsonBytes(input, limits)`: strict UTF-8 and JSON parse; rejects BOM, duplicate object member names (including escaped-equivalent names), malformed UTF-8, invalid Unicode surrogates, non-finite numbers, comments, trailing commas, oversized bodies, excessive nesting, and excessive AST node count. It returns a deeply frozen parsed value, JCS canonical string, and SHA-256 digest of the raw bytes.
- `canonicalizeSignedContract(input, options)`: requires a top-level signature member and canonicalizes the object with that one member omitted.
- `buildDomainSeparatedSigningBytes(domain, canonicalUnsigned)`: accepts only fixed OURSELF v0.1.0 contract domains.
- `verifyEd25519Contract(input, options)`: verifies a top-level Ed25519 signature over domain-separated JCS bytes using only the public key passed by the caller. The function does not read a public key from the envelope.
- `verifyPipePortalPolicyAuthorization(input, options)`: verifies the exact nested policy-authorization projection, recomputes the policy digest with the entire authorization member omitted, and requires an externally supplied expected key ID. This verifies the policy signature only; it does not activate the policy or independently verify the referenced OSOS decision.

## Trust boundary

The caller MUST resolve the supplied public key from an independently configured trust anchor and verify issuer identity, key ID, key usage, revocation, and policy before invoking the signature verifier. The envelope's own key, issuer, algorithm, or verification URL is never a source of trust.

This candidate supports EdDSA/Ed25519 only. Other algorithms fail closed. Schema validation, registry revision anti-rollback, record-digest verification, scope-subset checks, endpoint-map resolution, OSOS decision binding, replay persistence, audit custody, and service integration are separate responsibilities.

## Dependencies

- `@humanwhocodes/momoa@3.3.16` — AST parser retains object member entries so duplicate names can be rejected before object construction. Apache-2.0.
- `canonicalize@5.1.0` — RFC 8785 JCS canonicalizer. Apache-2.0.

Both dependencies are exact-version pinned with npm integrity hashes in package-lock.json. Do not replace with floating versions.

## Test coverage

The local suite covers RFC 8785 numeric serialization and UTF-16 property ordering, negative zero, ordinary `toJSON` data properties, duplicate keys at root/nested/escaped forms, invalid UTF-8, BOM, malformed JSON, lone surrogates, non-finite numbers, parser resource limits, top-level Ed25519 verification, nested PIPE|PORTAL policy projection, policy-digest tampering, key-ID binding, domain replay, payload mutation, algorithm substitution, malformed base64, and rejection of envelope-supplied key material.

The suite uses ephemeral test keys only. No production keys are generated or stored by this package.

## Non-claims

Passing this test suite does not prove production key custody, OSOS admission, trust-bundle verification, registry authenticity, resolver attestation, PIPE|PORTAL integration, external execution, persistence continuity, or independent effect witnessing.