# OURSELF Native Communications Reality

Status: **CONCEPT MORPH / ARCHITECTURE DOCTRINE**
Version: 0.1
Owner: OURSELF
Source concept: legacy consumer communications platforms, including TextNow
Canonical target: OURSELF-native communications capability

## 1. Identity of the work

OURSELF is not creating a TEXTNOW reality, a TextNow clone, or a new dependency on TextNow's application, carrier contracts, numbering model, or backend.

TextNow is one foreign reference surface from which to extract a capability concept: people and agents need to address one another, exchange asynchronous messages and media, establish live sessions, and receive trustworthy delivery and state feedback.

The object being built is **OURSELF Native Communications**: a sovereign communications capability within OURSELF, with optional interoperability to foreign communication networks.

The brand, app, vendor, and legacy transport are not the ontology.

## 2. Concept extraction

The legacy category bundles several distinct capabilities. OURSELF separates them:

1. **Identity** — who or what is communicating; identity must not be reducible to a vendor account or telephone number.
2. **Addressability** — how a principal, device, service, room, or agent can be reached; addresses are typed, resolvable, revocable, and policy-bound.
3. **Messaging** — durable asynchronous exchange of text and structured content.
4. **Live sessions** — synchronous voice, video, presence, and collaborative sessions.
5. **Media** — controlled exchange of files and rich content with provenance, access policy, and integrity commitments.
6. **Routing** — selection of a valid path across OURSELF-native nodes and permitted foreign networks.
7. **Continuity** — store-and-forward, multi-device synchronization, recontact, and recovery after interruption.
8. **Trust and governance** — admission, consent, authorization, abuse controls, privacy, retention, and evidence.
9. **Interoperability** — bounded adapters to legacy networks without surrendering identity, policy, state, or authority.
10. **Economic control** — transparent cost, resource allocation, and freedom from a single vendor's pricing or subsidy model.

These are separate primitives. A transport is not a communications reality.

## 3. Legacy moat decomposition

The following are hypotheses to investigate per provider and jurisdiction, not blanket claims that every legacy platform has every limitation.

| Inherited moat | What it controls | OURSELF replacement direction |
|---|---|---|
| Vendor identity silo | Account identity and recovery | OURSELF principal identity and recovery policy |
| Telephone-number dependency | Human-readable reachability | Typed OURSELF addresses; number as optional alias |
| Carrier / aggregator dependency | Last-mile SMS and voice | Multi-route adapter fabric; native IP first where suitable |
| App-store distribution | Client access and update channel | Multi-surface clients and open protocol contracts |
| Centralized service backend | Routing, presence, message state | Federated OURSELF nodes and governed state |
| Proprietary protocol / API | Portability and interoperability | Versioned protocol contracts and replaceable adapters |
| Single-provider economics | Pricing, subsidies, usage ceilings | Route-aware cost policy and provider portability |
| Device-bound continuity | Session and history availability | Identity-bound multi-device synchronization |
| Opaque delivery semantics | Whether a message was accepted or received | Explicit state machine and independently attributable receipts |
| Platform policy dependence | Account eligibility and service continuity | OURSELF admission and jurisdiction policy, with lawful external constraints respected |

No moat is declared obsolete solely because it is old. Each must be classified as: necessary physical constraint, replaceable implementation, useful compatibility surface, economic dependency, or governance boundary.

## 4. OURSELF-native target architecture

```text
OURSELF PRINCIPAL / AGENT IDENTITY
              |
              v
       ADDRESSABILITY GRAPH
              |
              v
     COMMUNICATION INTENT API
              |
              v
    AUTHORITY + CONSENT GATE
              |
              v
       ROUTING / POLICY PLANE
         /       |        \
        v        v         v
   NATIVE IP   STORE &   FOREIGN-NETWORK
   MESH        FORWARD   ADAPTERS
        \        |         /
         \       v        /
          DELIVERY / SESSION FABRIC
                    |
          MESSAGE / VOICE / MEDIA
                    |
          RECEIPT + RECONTACT
                    |
          OURSELF MEMORY / GRAPH
```

### Control plane

- Principal identity and key lifecycle
- Typed addresses and address resolution
- Presence and reachability observations
- Consent, authority, policy, and jurisdiction
- Routing eligibility and cost policy
- Device/session registration
- Abuse prevention, rate limits, blocklists, and safety controls
- Version negotiation and adapter admission

### Data plane

- Message envelopes
- Voice/video session signaling and media paths
- Media object transfer
- Store-and-forward queues
- Delivery and failure observations
- End-to-end encryption where the protocol and threat model support it

### Evidence and memory plane

- Immutable intent and transition identifiers
- Causal event lineage
- Delivery attempt and provider receipt references
- Explicit separation of accepted, submitted, delivered, read, and acknowledged
- Recontact and reconciliation
- Provenance and graph admission

## 5. Core object model

Initial conceptual objects:

- `Principal`: person, organization, device, service, or agent identity.
- `Address`: typed, scoped, resolvable route handle; may include aliases.
- `Endpoint`: a device or service currently capable of participating.
- `Conversation`: governed relationship and context container.
- `Message`: immutable content envelope with sender, recipient set, payload reference, policy, and causal metadata.
- `Session`: time-bounded synchronous interaction.
- `Route`: candidate path with jurisdiction, capability, cost, trust, and availability.
- `Adapter`: replaceable boundary to a transport or foreign network.
- `Intent`: requested communication action.
- `Admission`: policy decision binding principal, scope, recipient, and permitted effect.
- `Attempt`: one route-specific actuation attempt.
- `Receipt`: attributable observation from a route, endpoint, or recipient.
- `Recontact`: reconciliation of pending, delayed, contradictory, or missing observations.

Telephone numbers, carrier accounts, TextNow accounts, email addresses, usernames, and app IDs are aliases or external endpoints. None is the canonical OURSELF principal.

## 6. State semantics

Never collapse these states:

```text
DRAFTED
  -> DECLARED
  -> VALIDATED
  -> ADMITTED
  -> QUEUED
  -> ROUTE_SELECTED
  -> ACTUATING
  -> ACCEPTED_BY_ADAPTER
  -> SUBMITTED_TO_NETWORK
  -> DELIVERED_TO_ENDPOINT
  -> READ_OR_ACKNOWLEDGED (only when witnessed)
```

Failure and uncertainty are first-class states: REJECTED, FAILED, EXPIRED, UNKNOWN, RETRY_PENDING, and RECONCILIATION_REQUIRED.

An adapter ACK is not endpoint delivery. A local simulation is not an external network effect. A recipient read receipt is not proof of human comprehension.

## 7. Technology strategy

The design is transport-agnostic, but not transport-magical. Physical networks, spectrum, internet access, carrier interconnect, device permissions, operating-system policies, and jurisdictional requirements remain real constraints.

The strategy is to own the identity, addressing, policy, routing decision, durable state, and evidence model, while treating transport implementations as replaceable capabilities.

Candidate realization sequence:

1. Formalize principal, address, endpoint, message, conversation, session, route, and receipt contracts.
2. Build an OURSELF-native local message path with durable persistence and independently testable state transitions.
3. Add multi-device synchronization and store-and-forward.
4. Add native IP transport and presence.
5. Add voice/video session signaling and media transport.
6. Add end-to-end cryptographic identity and key lifecycle.
7. Add foreign adapters only where they create useful reach, including SMS/SMPP, SIP, email, and selected platform APIs.
8. Add federation and independent node operation.
9. Validate resilience, abuse controls, privacy, latency, delivery semantics, and cost.
10. Retire individual foreign dependencies only after OURSELF-native alternatives meet defined service and safety thresholds.

## 8. Admission criteria for each morph

A capability is not admitted because a schema or document exists. Each morph requires:

- Source concept and inherited dependency identified.
- Target primitive and contract defined.
- Threat model and jurisdiction recorded.
- Identity and authority boundaries defined.
- Runtime implementation present.
- Conformance tests pass.
- Failure and recovery behavior tested.
- Independent observation/evidence captured.
- Deployment and operational ownership established.
- Foreign dependency status stated accurately.
- Rollback and migration path established.

## 9. Immediate next morph

The next artifact should be the **OURSELF Communications Matter Model v0.1**, not a TextNow integration.

It should define the canonical schemas and state machines for Principal, Address, Endpoint, Conversation, Message, Session, Route, Adapter, Intent, Attempt, Receipt, and Recontact. The model must remain independent of any vendor or transport.

After that, implement the native local message vertical slice against repository-owned PostgreSQL. Its transport should be an OURSELF-owned local node interface, not a TextNow-named mock. Only then should external compatibility adapters be selected.

## 10. Constitutional invariants

```text
OURSELF IDENTITY != VENDOR ACCOUNT
OURSELF ADDRESS != TELEPHONE NUMBER
COMMUNICATIONS REALITY != TRANSPORT
ROUTING POLICY != CARRIER POLICY
ADAPTER ACK != ENDPOINT DELIVERY
LOCAL SIMULATION != EXTERNAL EFFECT
FOREIGN INTEROPERABILITY != FOREIGN SOVEREIGNTY
DECLARATION != EXECUTION
EXECUTION != WITNESSED EFFECT
```

**Canonical naming:** OURSELF Native Communications.
**Legacy reference:** TextNow concept / consumer messaging and telephony category.
**Not authorized by this document:** production traffic, carrier contracts, phone-number provisioning, paid service commitments, or claims of external delivery.
