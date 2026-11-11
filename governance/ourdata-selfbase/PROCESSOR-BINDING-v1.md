# OURDATASELFBASE → OURPROCESSORSELF Binding v1

**Binding ID:** OURDATASELFBASE-PROCESSOR-BINDING-001
**Version:** 1.0.0
**State:** LOCAL_SOURCE_BINDING_VERIFIED; PRODUCTION_DATA_AUTHORITY_NOT_ADMITTED
**Core branch:** governance/cognitive-commons-v1.0.0
**Processor implementation:** OURPROCESSORSELF

## 1. Bound artifacts

- Governing amendment: OURSELF-DATABASE-ESTATE/AMENDMENTS/OURDATASELFBASE-SOVEREIGN-DATA-REALITY-v1.0.0.md
- Envelope contract: OURSELF-DATABASE-ESTATE/CONTRACTS/SOVEREIGN-DATA-ENVELOPE-v1.md
- Schema: OURSELF-DATABASE-ESTATE/SCHEMAS/ourdata-envelope.v1.schema.json
- Processor schema mirror: OURPROCESSORSELF/contracts/schemas/ourdata-envelope.v1.schema.json
- Envelope validator: OURPROCESSORSELF/contracts/data-envelope.mjs
- Transition-journal contract: OURSELF-DATABASE-ESTATE/CONTRACTS/SOVEREIGN-DATA-TRANSITION-JOURNAL-v1.md
- Transition schema: OURSELF-DATABASE-ESTATE/SCHEMAS/ourdata-transition.v1.schema.json
- Deterministic transition verifier: OURPROCESSORSELF/contracts/data-transition.mjs
- Processor adapter: OURPROCESSORSELF/mcp/processor-control-plane.mjs
- MCP surface: OURPROCESSORSELF/mcp/server.mjs
- Conformance tests: OURPROCESSORSELF/test/data-envelope.test.mjs and OURPROCESSORSELF/test/data-transition.test.mjs

## 2. Binding semantics

The ProcessorControlPlane exposes `validateDataEnvelope` and `validateTransitionJournal` as pure validation methods. OURSELFMCP exposes `ourdata_envelope_validate` with optional exact payload bytes supplied as canonical Base64, and `ourdata_transition_journal_validate` for a supplied event array.

The validator:
- loads and validates against the versioned JSON Schema;
- enforces semantic bindings for content digest, byte count, lineage, authority/admission references, lifecycle claims, custody evidence references, and witness references;
- rejects unknown fields and unsupported schema versions;
- validates transition-event digests under the pinned `OURSELF-CANONICAL-JSON-SORTED-UTF8-v1` profile, full-journal sequence continuity, predecessor hashes, duplicate event IDs, nonce reuse across distinct transition IDs, exact preimage binding, content-addressed result targets, object-sequence increments, cross-transition object lineage, non-overlapping same-object transitions, and lifecycle ordering;
- returns the schema SHA-256 used by the processor;
- explicitly reports that authority was not granted, admission was not attempted, canonical state was not mutated, and no external effect occurred.

The validator does not resolve referenced authorities, admissions, receipts, custodians, or witnesses. It cannot prove that a custodian or witness is independent. It does not write to SELFSERVE, ALTONUMBUSELF, or any other storage surface.

## 3. Runtime tool contract

Tool: `ourdata_envelope_validate`
Capability: read-only structural and exact-byte validation
Input: `envelope`, optional `payload_base64`
Output: validation status, error list, payload verification result, schema digest, limitations, processor binding

Tool: `ourdata_transition_journal_validate`
Capability: read-only supplied-journal digest, sequence, replay, preimage, and lifecycle validation
Input: `events` (complete journal array from sequence zero)
Output: journal validation status, error list, event/transition counts, schema digest, limitations, processor binding

Side effects: NONE
Authority: NONE
Admission: NOT_ATTEMPTED
Canonical mutation: FALSE
Journal persistence: NOT_ESTABLISHED

A successful envelope result means only that the supplied envelope and optional bytes conform to the validator. A successful transition-journal result means only that the supplied event array has internally consistent digests, sequence, replay, and lifecycle structure. Neither result proves persistent append-only custody, object admission, canonical storage, independent witnessing, or REALISELF.

## 4. Verification

- OURPROCESSORSELF full suite: 83 tests passed, 0 failed.
- OURSELFMCP exposes 27 tools, including the two new read-only OURDATASELFBASE validators.
- Envelope tests: structural validation, exact-byte digest mismatch, authority binding, witness references, lineage continuity, custody evidence, unknown fields, ProcessorControlPlane binding, and OURSELFMCP tool exposure.
- Transition tests: canonical digest test vector, event digest verification, hash-chain continuity, sequence gaps, nonce replay, lifecycle ordering, exact preimage rules, content-address binding, object-sequence increments, cross-transition preimage/sequence continuity, overlapping-transition rejection, retirement evidence, ProcessorControlPlane binding, and OURSELFMCP tool exposure.
- Strict JSON-RPC parsing rejects duplicate object member names at every depth, including escaped duplicate keys; malformed and trailing JSON fails before request dispatch.
- Canonicalization golden vectors: `OURPROCESSORSELF/contracts/canonicalization-vectors.v1.json` contains three shared vectors that pass in Node (`test/canonicalization-vectors.test.mjs`), Python (`test/canonicalization-vectors.py`), and Swift (`test/canonicalization-vectors.swift`), including UTF-8 byte ordering of private-use and supplementary-plane object keys, Unicode escaping, slash, quote, newline, nested keys, and array ordering.
- The UTF-8 byte-order vector closes a discovered cross-runtime mismatch: JavaScript's native string sort used UTF-16 code-unit ordering while the Python/Swift implementations differed. The Node canonicalizer now compares UTF-8 byte sequences explicitly; all three runtimes match the same digest.
- Envelope and transition timestamps now require strict RFC3339 date-times with explicit timezone and valid calendar dates. Transition digest canonicalization rejects non-safe-integer numeric values and unpaired Unicode surrogates; malformed values return REJECTED rather than escaping the validator.
- Envelope schema digest: `a15c868cfeacba05dc46e69611fa6e4a453d25dc0a7235084dec394d20acd70e`.
- Transition schema digest: `a86cec37ef674b4d1e08bbdbba1629247ad44712c55a175312904f5498227b99`.
- Processor schema mirrors and governing schemas must remain byte-identical; each validator returns its loaded schema SHA-256.
- No database runtime, default storage backend, signer custody, independent human custodian, or independent witness was activated by this binding.

## 5. Admission boundary

This is a local source and runtime-tool binding. It is not a production data-store admission. Production activation still requires trusted identity/jurisdiction resolution, an admitted append-only journal and content-addressed storage adapter, separate write admission, signed post-write observation, later-runtime recontact, and independent custody/witness evidence.
