# OURSELF Communications Authority Admission Gate v0.1

Status: **FOUNDER AUTHORITY GATE — BLOCKED BY MISSING ADMITTED ISSUER**

Branch: reality/ourself-native-communications-v0.1

## Verified runtime evidence

The active local OURSELFD service is running from the existing consumer-proof runtime.

- OURSELFD health exposes only CREATE_LOCAL_WITNESS.
- OURSELFD health reports issuer_registry_default_deny=true.
- OURSELFD health reports graph_boundary=LOCAL_FILE_ADAPTER_ONLY.
- The active state trust registry at ourselfd/state/service-v1/trust/issuers.json contains schema_version=1 and issuers=[].
- The allowlist permits only CREATE_LOCAL_WITNESS. Shell, network, arbitrary paths, arbitrary payloads, and arbitrary executables are disabled.
- Its local graph contract explicitly says LOCAL_ONLY_NOT_INSTITUTIONAL_SELFGRAPH.
- Its witness observer runs as a separate child process on the same host and OS user; independent identity is not established.
- AgentBridge /ourself/state reports admission not granted, dispatch unauthorized, authority unchanged, and external effects false.

The OURSELFD POST /v1/actions path requires a valid Ed25519 authorization envelope, a matching enabled issuer-registry record, exact instance/capability/subject scope, request and parameter digests, policy version and digest, nonce, expiry, and matched runtime-process identity. The issuer registry is empty; therefore no issuer can currently authorize even the local witness action.

## Communications integration already prepared

The communications candidate now composes:

1. R3 trust-registry snapshot verification and revocation-journal evaluation.
2. R5 protected typed evidence, exact request binding, attestation verification, nonce consumption, and replay protection.
3. A separate OSOS admission issuer port.
4. CROP causal-order proof bound to the resulting admission.
5. PostgreSQL persistence of the signed-admission references and complete CROP proof payload.

R3 remains candidate trust/revocation verification. R5 remains evidence-only and explicitly returns admission NOT_CREATED. Neither component can create institutional authority. The communications bridge refuses to proceed without issueOsosAdmission and all trust dependencies.

The required OSOS issuer result shape is defined in schemas/osos-communications-admission-issuer-result.v0.1.schema.json.

## Required admitted dependencies

- **Issuer identity:** an OSOS/GATESELFWAY-admitted issuer principal and key identifier.
- **Signing custody:** an independently controlled Ed25519 signing service or protected key custody. The communications runtime must not mint its own institutional signing authority.
- **Issuer registry:** an admitted registry entry with public key, enabled state, classification, allowed instances, allowed capabilities, and allowed subjects.
- **Nonce registry:** durable, atomic, replay-resistant nonce consumption.
- **Trust and revocation:** admitted trust snapshot source, monotonic anchor, revocation journal, recontact, and independent witness verification.
- **OSOS admission service:** an issuer that consumes the verified R3/R5 evidence and returns a signed ALLOW decision bound to the exact intent, principal, recipient set, operation, effect scope, policy version, trust sequence/digest, revocation sequence/head, and validity interval.
- **Principal and endpoint identity:** admitted OURSELF principal authentication and endpoint key/node binding.

## Non-negotiable boundaries

- Do not populate the empty issuer registry with a self-generated or unadmitted key.
- Do not treat founder execution authority as a substitute for OSOS/GATESELFWAY institutional admission.
- Do not promote R3/R5 candidate outputs into authority.
- Do not use local witness receipts as institutional SelfGraph admission.
- Do not dispatch to foreign adapters or claim endpoint delivery until the relevant admission and endpoint protocol are independently verified.
- Keep the existing TextNow runtime and REVERSELF branch untouched.

## Founder decision required to resume authority integration

Designate the existing admitted OSOS/GATESELFWAY issuer service and issuer-registry record that the communications bridge must bind to; or authorize preparation of a new issuer candidate for formal OSOS/GATESELFWAY admission.

The designation must identify the issuer service/reference and key identifier, plus the admitted public-key provenance and signing-custody boundary. If no admitted issuer exists, the next deliverable is an issuer candidate and admission package—not an automatically trusted issuer.

Until that decision and evidence exist, the communications system remains a tested local-persistence and local-inbox candidate with no institutional authorization or external communications effect.
