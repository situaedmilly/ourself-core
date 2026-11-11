# SELFPI Witness Registry v1 — REVERSELF Source Audit 001

**Review date:** 2026-11-11
**Source repository:** ~/RUORA/projects/selfpi
**Branch / HEAD:** main / 8cfd6fccdb6ea7bb7d2ce482bd98104e61d5f8b7
**Target:** witness-registry/register.py, verify_chain.py, schema, tests, README
**Review class:** read-only source audit with isolated temporary-directory adversarial tests; not independent witness attestation

## ALCHEMY review

The local alchemy-thirdeye:latest model produced a hostile review. Its first claim that registration and verification hash different record fields was a false positive: registration computes the digest after adding sequence, received time, and predecessor hash; the verifier recomputes over that same complete record excluding only record_hash. That claim is rejected.

The model correctly directed attention to duplicate-key parsing, token resolution, calendar-time validation, and append-after-corruption behavior. The model response was truncated and is not treated as a complete audit.

## Confirmed source defects

All four results below were reproduced against the canonical source using isolated temporary directories. No source file or Pi runtime was modified.

| Probe | Observed result | Consequence |
|---|---|---|
| Duplicate JSON member names in one input object | Accepted; parser keeps the last value | Ambiguous input can be normalized silently |
| Arbitrary non-empty authorization_token | Accepted | Token is a required string, not a resolved authorization |
| Impossible timestamp 2026-99-99T99:99:99Z | Accepted | Regex checks shape, not calendar validity |
| Existing ledger record tampered, then new record submitted | Registration appends; subsequent verify_chain.py exits 1 | Writer appends onto known-corrupt history instead of failing closed |

The current verifier checks sequence/hash linkage but does not establish the authorization token's issuer, actor identity, jurisdiction, signer custody, or independent witness status.

## Existing conformance evidence

- Pi build artifact test suite: **19/19 passed**.
- Pi build artifact SHA256SUMS: all seven listed source files verified.
- The passing tests do not cover the four adversarial cases above: duplicate object members differ from duplicate witness IDs; missing-token rejection differs from token resolution; malformed timestamp syntax differs from impossible calendar dates; detecting tampering differs from refusing to append to a corrupted ledger.

## Runtime and custody observations

- SELFPI Gate 011 Phase D is recorded as historically SEALED in SELFPI-INFRASTRUCTURE-LEDGER.md; its record says the bounded container was stopped and removed after the witness test.
- Current Pi process inspection found no witness-registry process or listener. SELFSERVE v0.1.1/v0.2.0 processes remain active.
- selfadmin is not in the Docker group; Docker CLI access returns permission denied. No privilege escalation or group change was attempted.
- /var/lib/selfpi/witness-registry exists with UID/GID 10001 and mode 0700; it is not readable by selfadmin. Current ledger recontact is therefore unavailable through the authorized account.
- /dev/hwrng exists; no /dev/tpm* device was present. This does not establish hardware attestation.
- The Pi remains within the same Founder/operator control domain. Physical separation alone is not independent custody or independent witnessing.

## Gate disposition

- Phase D: historical PASS per the source ledger; current container inventory and persisted-ledger read-back are not independently reverified from selfadmin.
- Phase E: NOT BEGUN. The existing Gate 011 draft requires a separate phase-specific AUTHORIZE_ token. No Phase E code changes, container changes, Docker changes, or witness writes were made.
- Witness authority: NOT ESTABLISHED.
- Independent custodian/witness: NOT ESTABLISHED.
- Production SELFPI admission: NOT ADMITTED.

A versioned hardening phase must reject duplicate JSON keys, strictly validate RFC3339 calendar values, verify the full existing chain before append, and resolve authorization against a trusted authority. Those changes must not be silently applied to the sealed v0.1.0 image or ledger.
