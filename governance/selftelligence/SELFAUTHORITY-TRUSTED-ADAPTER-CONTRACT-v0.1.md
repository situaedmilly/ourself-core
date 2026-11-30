# SELFAUTHORITY · TRUSTED DECISION ADAPTER CONTRACT

Status: DESIGN COMPLETE CANDIDATE · IMPLEMENTATION BLOCKED BY INDEPENDENT TRUST PREIMAGE

## Purpose

Bind the existing OURSELF authority evaluation organ to a decision service whose decisions are independently attributable, cryptographically verifiable, scoped to a precise operation, revocable, replay-resistant, and witnessed.

The adapter is not a model prompt, a local boolean, a registry description, or an untrusted file. It is a trust-verification boundary between an authority request and a protected operation.

## Existing observed interface

OURPROCESSORSELF exposes ourself_authority with EVALUATE_AUTHORITY. The current implementation records an authority evaluation locally and returns UNRESOLVED, authorized=false, and TRUSTED_AUTHORITY_ADAPTER_NOT_BOUND. Protected operations fail closed with NOT_ADMITTED and no execution or external effect.

The existing authority-gate test suite passes 4/4 and confirms this behavior.

## Trust architecture

1. **Trust root**: independently controlled Ed25519 root identity and public verification material, with protected private signing custody.
2. **Root signer**: independently identified operator and signing device/HSM, separate from the Founder/operator runtime domain.
3. **Trust bundle**: signed INPUTSELFTRUSTSELF bundle binding root, issuers, endpoint identities, hardware identities, jurisdictions, validity, and revocation state.
4. **Identity bindings**: authenticated subject, runtime instance, device, source, target, and jurisdiction bindings. A hostname, model label, self-asserted ID, or IP address is not sufficient by itself.
5. **Delegation chain**: each grant is signed by an issuer whose authority is valid for the delegated capability and jurisdiction. No delegation may exceed its parent.
6. **Decision service**: evaluates a canonical request digest against the trust bundle and current revocation state.
7. **Decision envelope**: returns a signed, scoped decision with request digest, subject, target, capability, jurisdiction, constraints, nonce, validity window, and evidence references.
8. **Enforcement adapter**: protected MCP operations verify the signed decision at the actuation boundary. The adapter binds the decision to the exact operation and target, not merely to a broad capability label.
9. **Independent witness and custody**: a distinct trust domain preserves the signed decision, event receipt, and later recontact evidence.

## Request binding

A request must bind:
- request identifier and canonical request digest;
- requesting principal and execution instance;
- model/tool substrate as context, never as the source of authority;
- exact operation, capability, target resource, and requested effect;
- jurisdiction and purpose;
- grant chain and parent authority references;
- preconditions and expected postconditions;
- resource budget and reversibility classification;
- timestamp, nonce, and replay-protection context;
- source and evidence references.

## Decision evaluation

The decision service must verify, in order:
1. request structure and canonical digest;
2. subject and instance identity bindings;
3. root trust bundle signature and validity;
4. issuer certificate path and delegation chain;
5. grant status, scope, jurisdiction, validity and revocation;
6. exact action/target/capability intersection;
7. resource, safety, effect and reversibility constraints;
8. nonce uniqueness and replay state;
9. independent witness/custody availability required by the operation class.

A decision is DENY or INDETERMINATE when any required proof is absent, stale, contradictory, invalid, or unverifiable. No fail-open path exists.

## Decision and enforcement

The adapter returns a signed decision envelope. The MCP server must verify the envelope independently at the protected operation boundary. A successful authority evaluation does not itself prove execution. The execution receipt must bind the decision digest, actual operation, process identity, target, observed result, and independent witness evidence.

A decision token must be constrained by operation, target, principal, instance, jurisdiction, validity, nonce, and any required postconditions. It must not be reusable for another operation or target.

## Revocation and recovery

- Trust bundle and revocation state must be refreshable without deleting historical records.
- Emergency revocation must invalidate affected grants and outstanding decision tokens.
- Expired or unavailable trust state fails closed for protected operations.
- Recovery must preserve old signed evidence and record superseding trust state.
- Key rotation requires an independently witnessed ceremony and a verifiable chain from the prior trusted root or an independently established recovery root.

## Current preflight observations

The 2026-11-12 C10 certifier preflight and independent trust preimage review establish:
- no third independently administered certifier device or operator was identified;
- no external PKCS#11 HSM or signing provider was detected;
- no non-exportable root key, root CA, endpoint CSR, endpoint certificate, or signed trust bundle was created;
- OURSELFMAC and OURSELFPIMAC are the primary and witness endpoints, not independent certifiers;
- neither endpoint had independent identity/jurisdiction attestation;
- no dedicated read-only witness GitHub App credential was provisioned;
- an independent human custodian and independent witness were not established.

A fresh 2026-11-30 repository inspection found no key, certificate, public-key, or trust-bundle preimage in the inspected OURPROCESSORSELF, .ourself, governance, scripts, or src paths. This is a scoped file-path inventory, not a claim about every connected service or external system.

## Genuine admission blockers

The adapter cannot be safely bound to a self-created root within the same trust domain. The missing independent certifier, independent operator/custodian, signing HSM/provider, endpoint attestations, and signed trust bundle are trust preimages, not routine coding defects.

The architecture, schemas, validators, request canonicalization, test vectors, fail-closed decision verifier, and local replay-registry prototype can be developed independently. Trust-root creation, custody transfer, external endpoint attestation, and certificate issuance must wait for the independently controlled trust domain and its authorized operator.

## Non-goals

- Do not create a self-signed key and call it independent trust.
- Do not treat Mac and Pi under one operator as independent certifiers.
- Do not treat an existing GitHub connector token as a dedicated witness credential.
- Do not promote a local authority request into an authorization decision.
- Do not remove current MCP fail-closed behavior before the complete trust chain and enforcement tests pass.
