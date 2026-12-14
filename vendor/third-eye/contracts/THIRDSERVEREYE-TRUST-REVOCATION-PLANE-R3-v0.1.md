# THIRDSERVEREYE R3 — OSOS Trust & Revocation Plane
Status: isolated candidate / not OSOS-admitted / not connected to routes or execution.

## Trust registry snapshot
A signed snapshot binds registry identity, monotonic sequence, policy version, issue/expiry window and trust-root entries. Each root must carry a stable identifier, fingerprint, provenance reference, explicit admission status and expiry. The injected verifier validates signature and issuer trust; independent recontact must return the exact current sequence and digest; an independently read monotonic anchor rejects rollback and same-sequence forks. The digest excludes the signature field.

## Revocation journal
Events are append-only, contiguous, unique-ID, policy-version-bound records with timestamp, grant ID, previous hash and canonical SHA-256 record digest. The independently read monotonic anchor supplies sequence/head and a revocation checkpoint; entries replay from that anchor. Independent recontact must match the exact current head and policy. A separate witness verifier must confirm an independent receipt. Revoke/reinstate events derive state; unknown or inconsistent evidence denies.

## Boundaries
Injected adapters are trust dependencies, not proof that infrastructure is admitted. This candidate creates no keys, trust roots, grant issuance, OSOS authority, persistence, signatures, admission, route integration, dispatch or effect. Hashes establish content integrity only. Test doubles are not institutional evidence.

## Admission requirements
Independent OSOS trust-root governance and admission receipts; production signature verifier; durable monotonic anchor; append-only revocation custodian; replay/recontact service; policy release and rollback governance; independent witness custody; security review; OSOS admission record; only then separately consider route/broker integration.
