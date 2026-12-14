# THIRDSERVEREYE R5 — Protected Verification Interface v0.1

## Status
Candidate-only verification primitive. Not connected to R4 composition, HTTP routes, OSOS admission, a dispatch broker, or production trust roots.

## Security objective
Prevent raw candidate result objects from being accepted as proof. A verifier invocation must produce a signed attestation bound to one request. The protected interface verifies the signature/provenance, request digest, nonce, freshness, verifier identity, evidence digest, and the full authorization context before issuing an opaque in-process token.

## Interface
- `invoke({verifierId, request, nonce})`: invokes only a verifier registered when the interface is constructed. Caller-supplied result objects are not accepted.
- `consume({token, request, expectedVerifierId, now})`: accepts only an object branded in the interface's private WeakMap, checks exact request digest and request ID, validates typed claims, and consumes the token once.
- `verifyAttestation`: independently injected signature/provenance verifier. It must verify the canonical attestation bytes against a configured trusted verifier key and key lifecycle.
- `consumeNonce`: independently injected atomic durable nonce reservation. It must reject duplicate nonce/request pairs across workers and restarts.

## Required claim binding
principalId, grantId, capabilityId, audience, realityId, operation, scopes, policyVersion, trustSequence, trustDigest, revocationSequence, revocationHead, requestId, nonce, verifierId, issuedAt, expiresAt, evidenceDigest, keyId.

## Threat boundaries
- WeakMap branding prevents ordinary caller fabrication/substitution only inside this process and this interface instance.
- Signed attestation verification establishes provenance only if the verifier key is independently trusted, protected, rotated, and revocable.
- Nonce replay defense across processes/restarts requires an atomic durable store; an in-memory Set is test-only and insufficient for production.
- A compromised process can bypass its own in-process controls. Production requires process isolation, authenticated IPC, protected keys, independent OSOS policy evaluation, durable monotonic trust/revocation state, and independent effect witnesses.
- Candidate callbacks and test doubles are not authority.

## Fail-closed conditions
Unknown verifier, missing dependency, verifier exception, invalid envelope, signature/provenance failure, context mismatch, expired or future-dated evidence, nonce-store error/replay, forged/substituted token, wrong verifier, stale token, changed claim, or token reuse all deny.

## Non-effects
No authority is created. No admission is issued. No actuation is performed. No effect is asserted.
