# PIPE|PORTAL JCS Input Gate — Reference Candidate

**Version:** 0.1.0  
**Status:** ISOLATED REFERENCE IMPLEMENTATION / NOT INTEGRATED  
**Node.js:** 22 or newer

This package is an isolated reference implementation for strict raw-JSON handling, RFC 8785 canonicalization, and Ed25519 verification with an externally supplied trusted public key.

It is not connected to the live PIPE|PORTAL process and is not a production authority issuer, trust-anchor manager, registry host, admission service, endpoint-map owner, dispatcher, or BOOTWITNESS.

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
- `verifyCapabilityRegistrySnapshot(input, options)`: requires a trusted schema-validator callback, verifies the registry signature and issuer key ID, enforces snapshot time bounds and a caller-supplied monotonic revision floor, verifies each record digest, and rejects duplicate record IDs/capability tuples and non-opaque endpoint references. The caller remains responsible for persisting the accepted revision/digest.
- `verifyOsosCapabilityDecision(input, options)`: requires a trusted schema-validator callback and expected OSOS key ID; verifies an ALLOW decision is bound to the exact workload identity, issuer, reality, node, capability/version, policy digest, requested scopes, and validity window.
- `resolveCapabilityFromRegistry(options)`: accepts only in-process branded registry/decision objects returned by the verifiers, resolves one exact capability tuple, checks ACTIVE status, record validity, scope subset, snapshot expiry, and the required OSOS decision. It returns only the opaque endpoint reference; it does not map URLs or dispatch.
- `computeCanonicalRequestDigest(input, options)`: computes lowercase-hex SHA-256 over JCS of the complete execution-request object, including the proof-of-possession envelope; no member is omitted.
- `verifyCapabilityResolutionAttestation(input, options)`: verifies the resolver signature and binds the attestation to the original request digest, verified registry/record, capability, OSOS decision, trusted endpoint audience/TLS identity, and all relevant expiry bounds. It requires branded in-process context objects and trusted schema/endpoint-map inputs.

## Trust boundary

The caller MUST resolve the supplied public key from an independently configured trust anchor and verify issuer identity, key ID, key usage, revocation, and policy before invoking the signature verifier. The envelope's own key, issuer, algorithm, or verification URL is never a source of trust.

This candidate supports EdDSA/Ed25519 only. Other algorithms fail closed. The caller supplies the schema validator and trusted revision floor. Durable revision/digest persistence, trust-anchor and revocation custody, caller proof-of-possession verification, payload-specific schema validation, endpoint-map custody/resolution, replay persistence, audit custody, and live dispatch/service integration remain separate responsibilities.

## Dependencies

- `@humanwhocodes/momoa@3.3.16` — AST parser retains object member entries so duplicate names can be rejected before object construction. Apache-2.0.
- `canonicalize@5.1.0` — RFC 8785 JCS canonicalizer. Apache-2.0.
- `ajv@8.17.1` and `ajv-formats@3.0.1` — test-only JSON Schema 2020-12 contract validation; not runtime dependencies.

All dependencies are exact-version pinned with npm integrity hashes in package-lock.json. Do not replace with floating versions.

## PORTAL v0.2 strict-input candidate

The sibling `portal-adapter.v0.3-candidate.mjs` adds a strict base64url/UTF-8/JSON decoder and Ajv shape validation before delegating to the existing v0.2 admission verifier. It rejects duplicate JSON members and noncanonical encodings without changing the v0.2 signature bytes. **Compatibility is intentionally legacy:** the v0.2 verifier still signs only the decision object with its existing canonical JSON routine and has no domain separation. This candidate is not imported by the live `pipeportal-server.mjs` and does not activate ingress.

## Canonical schema fixtures

The JSON schemas under `test/contracts/` are exact test fixtures copied from the canonical `situaedmilly/ourself-distribution` branch `realiself/rbr-001-foundation`. Their source Git blob SHAs are recorded in `test/contracts/SCHEMA-SOURCES.md`. Governance ownership remains in `ourself-distribution`; do not independently edit these copies.

## Test coverage

The local suite uses Ajv 2020-12 validators compiled from the pinned contract fixtures in `test/contracts/`, in addition to RFC 8785 and cryptographic tests. Coverage includes numeric serialization and UTF-16 property ordering, duplicate keys, invalid UTF-8/Unicode, parser resource limits, policy projection and digest binding, signed registry snapshots and record digests, revision rollback, OSOS identity/scope/expiry binding, capability lifecycle and admission gating, complete request digests, resolver-attestation binding, trusted audience/TLS identity, authority-bounded expiry, domain replay, payload mutation, algorithm substitution, malformed signatures, and rejection of envelope-supplied key material.

The suite uses ephemeral test keys only. No production keys are generated or stored by this package.

## Non-claims

Passing this test suite does not prove production key custody, OSOS admission, trust-bundle verification, production registry authenticity, production resolver attestation, caller authentication, PIPE|PORTAL integration, external execution, persistence continuity, or independent effect witnessing.