# OURSELFD readiness matrix

This matrix describes the source-controlled bounded candidate. It does not
assert institutional or production readiness. Status values are limited to
`VERIFIED`, `PARTIAL`, and `MISSING`.

| Dimension | Status | Evidence and boundary |
| --- | --- | --- |
| Ed25519 authorization verification | VERIFIED | 28-test candidate suite uses ephemeral test-only keys; invalid signatures are denied and persisted signatures are rechecked by fresh-process E2E readback. |
| Exact request binding | VERIFIED | Signed request digest binds schema version, request ID, nonce, and intent; substitutions are rejected in unit tests and fresh-process readback. |
| Policy and capability binding | VERIFIED | Signed policy digest is compared with loaded policy/capability contracts; mismatches are denied. |
| Strict HTTP JSON ingress | VERIFIED | Strict JCS input parser rejects duplicate object members, invalid UTF-8, UTF-8 BOM, malformed JSON, and oversize bodies before authorization or effects. |
| Expiry, instance, nonce, and replay enforcement | VERIFIED | Tests cover expiry, wrong instance, nonce mismatch, replay, and tampered replay-ledger rejection. |
| Fixed actuator and observer subprocesses | PARTIAL | Only the fixed witness action is wired and subprocess outputs are bounded; both children still run as the same OS user without an enforced sandbox boundary. |
| Observer identity independence | MISSING | The observer is a separate process on the same host/user; independent identity is explicitly false in receipts and E2E proof. |
| Bound receipt and local graph admission | PARTIAL | Receipt and local file graph are checked and recontacted; neither is institutional SELFGRAPH admission, and local owner-level tampering is not prevented by an external authority. |
| Service lifecycle and health | VERIFIED | Isolated candidate E2E starts, health-checks, stops, restarts, recontacts persisted evidence, and rejects replay. This is test-harness evidence only. |
| Current-user macOS LaunchAgent for this candidate | MISSING | A separate host-local consumer-proof copy was observed on loopback port 49605, but it is outside this source-controlled candidate and was not modified or redeployed here. |
| Production issuer identity and key custody | MISSING | No governed production issuer or key-management/rotation mechanism is provisioned. Tests use an `EPHEMERAL_TEST_ONLY` key. |
| OS-level isolation and production deployment hardening | MISSING | Same-user process boundaries are not a security sandbox and do not establish a production service identity or key custody. |
| Institutional SELFGRAPH connection/admission | MISSING | The implemented adapter writes only local files and reports `institutional_selfgraph: false`. |
| PIPE|PORTAL / OSOS admission integration | MISSING | The candidate is not connected to the live PIPE|PORTAL listener, OSOS decision verifier, or GATESELFWAY authority chain. |
| Webhook ingress | MISSING | No `selfwebhook/` implementation exists in this candidate. |

The strict input parser does not change the v1 authorization-signature
canonicalization. The existing request digest/signature contract remains legacy
canonical JSON and is not yet migrated to JCS or domain-separated signing.

All test evidence is local mechanism evidence only. It does not establish
production authority, independent witnessing, external graph admission,
cross-host recovery, or institutional OSOS admission.