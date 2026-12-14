# OURSELF Communications Matter Model v0.1

Status: **SCHEMA CANDIDATE / NOT ADMITTED**
Branch: `reality/ourself-native-communications-v0.1`
Canonical schema: `schemas/communications-matter-model.v0.1.schema.json`

## Purpose

Define transport-neutral contracts for OURSELF communications matter before implementing runtime behavior. The JSON Schema validates object shape and local field constraints only. It does not establish principal authenticity, key possession, authority, consent, admission, durable persistence, delivery, or independent witness.

## Canonical objects

| Object | Identity and responsibility |
|---|---|
| Principal | Person, organization, device, service, or agent identity within an authority domain. |
| Address | Typed, scoped, resolvable handle owned by a principal; external identifiers remain aliases. |
| Endpoint | Device, client, service, or node capable of participating under a lease and capability set. |
| Conversation | Governed context with participants, membership version, and policy reference. |
| Message | Immutable content envelope with sender, recipients, payload reference, policy, and causal lineage. |
| Session | Time-bounded synchronous interaction with explicit media capabilities and lifecycle. |
| Route | Candidate path with transport class, jurisdiction, trust, cost, capability, and availability. |
| Adapter | Replaceable transport boundary with protocol version, lifecycle, and explicit external-effect scope. |
| Intent | Requested operation, actor, target, policy context, effect class, idempotency key, and expiry. |
| Admission | Authority-issued decision scoped to an intent, recipients, validity interval, and evidence references. |
| Attempt | One route-specific actuation attempt, linked to the admission and idempotency key. |
| Receipt | Attributable observation with source, observation type, evidence reference, and verification level. |
| Recontact | Reconciliation process for missing, delayed, or contradictory observations. |

## Relationship constraints

1. A Principal may own multiple Addresses and Endpoints.
2. An Address resolves to a Principal or Endpoint under a resolver policy; it is not itself identity proof.
3. A Conversation contains a versioned participant set. Membership changes increment `membership_version`.
4. A Message belongs to one Conversation, has one sender, and one or more intended recipients.
5. A Session may be associated with a Conversation but has its own participant and media lifecycle.
6. A Route resolves a destination Address and may reference one Adapter when its transport class is `FOREIGN_ADAPTER`. Route classes are `LOCAL_NODE`, `NATIVE_IP`, `STORE_FORWARD`, and `FOREIGN_ADAPTER`.
7. An Intent may produce zero or more Attempts; each Attempt must reference one Admission and one selected Route.
8. An Admission is bound to an Intent, issuer, scope, recipient set, nonce, digest, and validity interval. Runtime verification must independently validate issuer authority, signature, revocation, expiry, and exact scope.
9. A Receipt observes one Attempt. Receipt claims do not become trusted merely because the schema accepts them.
10. A Recontact groups evidence for one subject and records a reconciliation outcome without rewriting prior receipts.

These cross-object rules require runtime validation and database constraints; JSON Schema alone cannot enforce referential integrity or temporal consistency.

## State machines

### Intent

`DRAFTED -> DECLARED -> VALIDATED -> ADMITTED`

Terminal or alternate outcomes: `REJECTED`, `EXPIRED`, `CANCELLED`.

Only a verified, unexpired Admission for the exact Intent and requested effect permits an Attempt to be created. A schema-valid Admission object is not sufficient. Route class must match effect exactly: `LOCAL_ONLY -> LOCAL_NODE`, `NATIVE_NETWORK -> NATIVE_IP | STORE_FORWARD`, and `FOREIGN_NETWORK -> FOREIGN_ADAPTER`. The current external-effect posture permits only explicitly sandbox-scoped foreign adapters; bounded production effects remain blocked.

### Attempt

`CREATED -> ACTUATING -> PERSISTED_LOCALLY` for `LOCAL_NODE`.

Transport paths may proceed through `ACCEPTED_BY_ADAPTER` and `SUBMITTED_TO_NETWORK` only when those observations actually occur; they are not synonyms for local persistence.

Alternate outcomes: `FAILED`, `UNKNOWN`, `CANCELLED`.

`ACCEPTED_BY_ADAPTER` means only that the adapter accepted the operation. It does not mean network submission or endpoint delivery.

### Session

`PROPOSED -> RINGING -> ACCEPTED -> ACTIVE -> HELD -> ACTIVE -> ENDED`

Alternate outcomes: `FAILED`, `EXPIRED`. A session's media capabilities and participant authorization are checked independently of signaling state.

### Receipt evidence ladder

- `QUEUED`: local durable queue observation.
- `ACCEPTED`: adapter acceptance observation.
- `SUBMITTED`: network submission observation.
- `DELIVERED`: endpoint delivery observation.
- `READ` / `ACKNOWLEDGED`: recipient or endpoint assertion, requiring its own provenance and verification.
- `FAILED` / `REJECTED` / `EXPIRED`: negative observations.

Never infer a later stage from an earlier stage. Conflicting receipts trigger Recontact; they are not silently overwritten.

## Constitutional and security invariants

- **Identity:** external account IDs, phone numbers, email addresses, and usernames are aliases, not canonical Principal IDs.
- **Addressability:** address resolution is policy-bound, time-aware, and revocable.
- **Authority:** technical eligibility is not institutional authorization. Admission is an independently verifiable decision, not a caller-supplied boolean.
- **Consent:** recipient, conversation, and media permissions are evaluated for the specific operation.
- **Replay resistance:** every admitted operation carries a nonce, expiry, exact scope, and idempotency key; runtime persistence must enforce uniqueness and replay handling.
- **Immutability:** Message content envelopes and historical Receipts are append-only. Corrections are new linked events.
- **Delivery semantics:** adapter acknowledgment is not endpoint delivery; delivery is not read; read is not comprehension.
- **External effects:** no foreign-network effect occurs unless an independently verified admission and an explicitly admitted adapter authorize that exact scope.
- **Fail closed:** absent, malformed, expired, revoked, contradictory, or unverifiable authority/evidence blocks actuation.
- **Privacy:** payload content and metadata have separate access, retention, and disclosure policies. Schema fields do not authorize broad collection.

## PostgreSQL realization candidate

`db/migrations/003_ourself_native_communications.sql` adds 20 communications persistence tables without modifying the legacy TextNow or REVERSELF tables. It includes foreign-key relationships, idempotency constraints, 11 triggers, state-transition guards, admission-to-attempt linkage with persisted CROP proof references/digests, route/effect matching, append-only message and evidence surfaces, a leased transactional outbox, endpoint inbox persistence, and row-level security enabled without client policies.

Messages snapshot `membership_version`. Database guards require an open conversation, an active sender and recipient at that version, a recipient-owned address, and a contiguous per-conversation sequence serialized by a conversation-row lock. `LOCAL_NODE` attempts have an explicit `PERSISTED_LOCALLY` state rather than borrowing adapter-acceptance semantics.

`scripts/ourself-native-communications-postgres.test.mjs` is a transactional conformance harness. It requires an explicitly designated disposable test database and rolls its fixtures back. It was executed against an isolated PostgreSQL 17.12 instance on OURSELFMAC: **18 checks passed**, including membership enforcement, recipient-address ownership, sequence continuity, route/effect matching, state transitions, append-only evidence, and production-adapter blocking. The migration was applied twice to the disposable database; the second application passed, confirming idempotent DDL behavior for this candidate. No persistent or production database was changed.

`scripts/communications-schema.test.mjs` validates the Draft 2020-12 schema: **13 valid object examples accepted; six malformed examples rejected**. Run it with `npm run communications:schema:test`. Run the PostgreSQL harness with `npm run communications:postgres:test`.

### Security boundary

The SQL admission trigger checks intent linkage, ALLOW decision, expiry, and route class. CROP proof reference, digest, and complete JSONB proof payload are persisted with each Admission. A canonical key-order digest is recomputed before persistence and reproduced after the JSONB round-trip. It does **not** cryptographically verify `signature_ref`, issuer trust, revocation, or institutional authority. Those checks must be performed by a separately trusted verifier before a production-capable runtime can admit an Attempt.

RLS is enabled with no client policies. Table-owner and superuser bypass, plus deployment-role configuration, remain explicit review items. The current migration is a persistence candidate, not an admitted application security boundary.

## Local messaging API candidate

`src/communications/local-messaging-api.mjs` implements a loopback-oriented HTTP API candidate for conversation creation, local message persistence, idempotent retry, and conversation message retrieval, authorized endpoint registration, endpoint inbox retrieval, and explicit acknowledgement. The listen helper refuses non-loopback bind addresses. The server requires injected OURSELF principal authentication, conversation-membership authorization, endpoint-registration authorization, and a trusted intent authority verifier; missing authentication or authority dependencies fail closed.

A successful send creates a `LOCAL_ONLY` Intent, obtains a verifier-issued Admission bound to a CROP causal-order proof, persists the immutable Message and recipient bindings, creates `LOCAL_NODE` Attempts, writes a transactional outbox event, and records an `UNVERIFIED` local `QUEUED` receipt. The response is `PERSISTED_LOCALLY`. A database-only `LOCAL_NODE` worker claims outbox rows with `FOR UPDATE SKIP LOCKED`, uses expiring claim leases, retries when no eligible endpoint exists, and materializes messages into registered endpoint inboxes. Endpoint acknowledgements are recorded as `UNVERIFIED` endpoint assertions. This establishes durable local inbox availability, not device delivery, network submission, or external communications effects.

`scripts/local-messaging-api.test.mjs` passed **36 checks** against a separate disposable PostgreSQL 17.12 database. The test authenticator uses an explicit test header, endpoint authorizer and authority verifier are test-only fixtures, and the CROP event factory supplies synthetic test evidence. These fixtures do not establish OURSELF identity or institutional authority and must never be used as production adapters.

Run with `npm run communications:local-api:test` and an explicitly designated loopback database whose name ends in `_test`.

## THIRDSERVEREYE authority bridge candidate

The communications authority path now has a composition adapter at `src/communications/third-eye-authority-verifier.mjs`. It composes the pinned R3 trust/revocation evaluator and R5 protected typed-verification interface, then requires a separate OSOS admission issuer. The outer communications admission adapter binds the resulting signed decision to a CROP proof.

The exact upstream R3 and R5 source, contracts, and tests are pinned under `vendor/third-eye`. `scripts/verify-third-eye-vendor.mjs` checks all six vendored Git blob hashes against the recorded upstream commits. The candidate test command is `npm run communications:authority:test`. It passed **40/40 tests**, including the pinned upstream R3/R5 suites, seven composition tests, and the CROP adapter tests.

This composition is still a candidate integration. R3 returns candidate trust/revocation verification; R5 returns evidence-only and explicitly does not create admission. The OSOS admission issuer, production issuer registry, cryptographic key custody, durable nonce store, independent witness service, and real context resolver remain injected dependencies. Tests use synthetic trust snapshots, signatures, witness receipts, nonce storage, and an OSOS issuer fixture. They do not create production authority.

## Current local runtime integration evidence

The local OURSELFD health endpoint currently exposes `CREATE_LOCAL_WITNESS` as its capability, reports `issuer_registry_default_deny=true`, and identifies its graph boundary as `LOCAL_FILE_ADAPTER_ONLY`. AgentBridge `/ourself/state` reports admission not granted, dispatch unauthorized, authority unchanged, and external effects false.

The exact issuer result contract is defined in `schemas/osos-communications-admission-issuer-result.v0.1.schema.json`; the verified runtime evidence and founder decision boundary are recorded in `docs/architecture/ourself-communications-authority-admission-gate-v0.1.md`.\n\nAccordingly, the new communications API is not yet wired to an admitted OURSELF principal authenticator or OSOS issuer. The R3/R5 composition is ready for those dependencies, but neither the local witness capability nor a successful candidate test can substitute for institutional admission.

## Implementation boundary

This artifact is a schema candidate. It does not authorize production traffic, carrier or aggregator integration, phone-number provisioning, paid commitments, or external delivery claims.

The next implementation morph is the OURSELF authority and endpoint integration boundary:
1. Bind request authentication to the admitted OURSELF Principal identity service; remove the test-header authenticator.
2. Bind conversation and endpoint registration to actual consent and policy decisions.
3. Connect the admission adapter to an independently admitted OSOS/GATESELFWAY verifier with issuer trust, signature, revocation, nonce, expiry, and exact-scope verification.
4. Replace synthetic CROP event fixtures with independently witnessed, source-bound events; CROP itself remains an ordering verifier, not a trust root.
5. Establish non-owner database roles, least-privilege grants, explicit RLS policies, and FORCE RLS behavior before persistent deployment.
6. Bind endpoint key custody and node identity to an admitted endpoint protocol; independently verify endpoint acknowledgements.
7. Add Recontact reconciliation for contradictory, delayed, and missing endpoint evidence before enabling any external federation.

No external adapter is admitted by this schema.
