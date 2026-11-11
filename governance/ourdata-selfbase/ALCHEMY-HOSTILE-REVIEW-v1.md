# ALCHEMY THIRDEYE Hostile Review — OURDATASELFBASE v1

**Review ID:** ALCHEMY-OURDATASELFBASE-HOSTILE-REVIEW-001
**Date:** 2026-11-11
**Reviewer:** Local ALCHEMY THIRDEYE model `alchemy-thirdeye:latest`
**Review class:** Model-generated adversarial analysis; not an independent human audit or trust-root attestation

## 1. Accepted findings

1. **No production substrate is bound.** The envelope validator does not resolve SELFSERVE objects, append-only journal state, predecessor existence, authority, admissions, receipts, or witness identity. This is an explicit source/runtime-tool boundary, not production data admission.
2. **Lineage remains declarative until resolved.** A predecessor reference and digest do not prove that the predecessor exists in an immutable, continuous journal.
3. **Persistent replay protection remains unimplemented.** A read-only transition-journal verifier now checks unique event IDs, nonce reuse across distinct transition IDs, complete journal sequence/predecessor continuity, event hashes, lifecycle order, exact preimage, content-address target, result object sequence, cross-transition digest/sequence continuity, and non-overlapping operations on the same object. It does not maintain a persistent nonce registry or perform compare-and-swap against live storage.
4. **Custody and witness references are unresolved.** A string reference is not proof of independent custody or independent witnessing.
5. **The 83/83 unit-test result is local conformance evidence only.** It does not prove external storage behavior, runtime custody, or global REALISELF.
6. **Cross-runtime canonicalization is now pinned and partially conformance-tested.** The event schema requires `OURSELF-CANONICAL-JSON-SORTED-UTF8-v1`; three shared ASCII, Unicode/escaping, and UTF-8 object-key-ordering golden vectors pass in Node, Python, and Swift. The profile is not RFC 8785/JCS. The Node implementation explicitly sorts object keys by UTF-8 byte sequence, rejects non-safe-integer numbers and unpaired Unicode surrogates, and the event validator fails closed on malformed canonical values. Future ingress implementations must use duplicate-key rejection and pass the same vectors; broader numeric edge-case vectors remain a future conformance expansion.

## 2. Rejected or corrected findings

### 2.1 Alleged authority deadlock

ALCHEMY described the distinction between a read-only validator and later admission as a contradiction. It is not. The envelope supports pre-admission lifecycle states such as `DECLARED`, `OBSERVED`, and `INTEGRITY_VERIFIED`; their authority and admission references may be null. Only an envelope asserting an admitted or later lifecycle must bind the applicable authority and admission references. The processor intentionally returns `authority_granted=false` and `admission_attempted=false`.

A validator must never grant authority merely to make its own schema appear operational.

### 2.2 Alleged uselessness of unresolved custody references

Empty custody references are permitted for a declared, unadmitted object. Their purpose is to define the future resolution contract, not to claim that custody has already been established. The validator rejects an affirmative independent-custody claim without evidence references, and still does not certify those references.

## 3. Adjudicated next gates

1. **Completed locally:** define a separate versioned transition-event schema with unique event/transition IDs, a 256-bit nonce, operation, exact target, expected preimage digest, resulting payload/envelope digest, journal sequence, previous-event digest, authority/admission references, and event type.
2. **Completed locally:** implement a deterministic complete-journal verifier for event/hash-chain continuity, sequence and nonce replay, lifecycle ordering, exact preimage, content-addressed result, object-sequence increments, cross-transition object continuity, and non-overlap.
3. **Still pending:** implement and admit a persistent content-addressed storage adapter with immutable object creation, no in-place overwrite, exact-byte read-back, and compare-and-swap against the admitted preimage.
4. Bind the adapter to a fresh scoped admission and a separate receipt signer. Keep storage selection optional until a separately admitted default-backend transition exists.
5. Connect trusted SELFPI identity, jurisdiction, authority, admission, receipt, and witness resolvers.
6. Establish independent human custody and a witness outside the founder/operator control domain.

## 4. ALCHEMY-to-OURSELFMCP execution canary

After the review, the ALCHEMY orchestrator was updated to expose the two OURDATASELFBASE validators and support per-generation outer and nested MCP allowlists, bounded token output, and no-think routing. Four orchestrator boundary tests passed. Generation `gen-20261111T163924-afdb7c` exposed only `ourself_mcp_call`, with nested allowlist limited to `ourdata_envelope_validate` and `ourdata_transition_journal_validate`. Both MCP calls returned successfully; both validators rejected the deliberately invalid inputs, granted no authority, and performed no canonical mutation or journal persistence. No other tool was called. See `ALCHEMY-MCP-CANARY-001.md`.

ALCHEMY's final prose characterized the validators as supplied-input structural checks, not authority. It identified unresolved receipt/witness reference resolution and absent independent custody/witnessing as the primary remaining gates. The exact negative-test results are recorded in `ALCHEMY-MCP-CANARY-002.md`; empty-journal persistence was not attempted and `journal_persisted=false`.

## 5. SELFSERVE signed recontact observation

Using the existing OURSELF Core virtual environment (`cryptography 50.0.2`), the original v0.1.1 and v0.2.0 clients were rerun with GET-only signed recalls. Both returned HTTP 200, verified the service receipt signature, matched the exact payload digest and byte count, and returned `RECONTACT_VERIFIED`. v0.1.1: 332 bytes, SHA-256 `4d797cc9…e1894f`, receipt `MEMADM-F402E13372524C96897BD8D7C647AB1A`; v0.2.0: 347 bytes, SHA-256 `7bb34773…ade09d`, receipt `MEMADM-SEP-751333DB3BF54497A458C814D44DA1A2`. Both services report `authority=NONE`, `execution=NONE`, `rootHardware=NOT_ESTABLISHED`, `signing=PI_FILE_BACKED_ED25519`, and `binding=LOOPBACK_ONLY` over an SSH reverse tunnel. This proves signed recontact, not independent custody or canonical storage admission.

## 6. Parser and canonicalization hardening

The OURSELFMCP JSON-RPC boundary now uses a strict parser that rejects duplicate object member names at every depth, including names that become duplicates after escape decoding. This closes the duplicate-key ambiguity identified in review. The transition digest uses a documented UTF-8-byte-sorted JSON canonicalization profile rather than full RFC 8785 JCS. A cross-runtime probe exposed a real ordering mismatch: JavaScript native string sorting compares UTF-16 code units, which can disagree with UTF-8 ordering for private-use and supplementary-plane keys. The Node implementation now sorts by UTF-8 bytes; the added `UNICODE_KEY_UTF8_ORDER_001` vector passes in Node, Python, and Swift. Strict RFC3339 timestamps, real calendar dates, safe-integer-only numbers, and rejection of unpaired surrogates are also covered. A future multi-language implementation must reproduce all three vectors or adopt a separately versioned canonicalization profile.

The verifier accepts only a complete journal from sequence zero. A trusted checkpoint format is still required before partial-segment verification can be admitted. The validator cannot prove that the underlying journal is append-only or complete against an external rewrite/truncation.

## 7. Disposition

The envelope schema and read-only Processor/MCP validators remain a valid structural foundation. The persistent production store and journal, trusted resolvers, independent custody, independent witness, and default writer integration remain **NOT_ADMITTED**.

ALCHEMY's recommendations to provision SQL as canonical storage or rebase the divergent ALTONUMBUSELF histories are rejected because they conflict with the founder's explicit no-SQL directive and the repository-preservation boundary.
