# OURSELFD readiness matrix

This matrix describes the bounded local implementation, not institutional or
production readiness. Status values are limited to `VERIFIED`, `PARTIAL`, and
`MISSING`.

| Dimension | Status | Evidence and boundary |
| --- | --- | --- |
| Ed25519 authorization verification | VERIFIED | Positive and invalid-signature cases in `test/runtime.test.mjs`; persisted signature rechecked by the fresh-process E2E readback. |
| Exact request binding | VERIFIED | Signed `request_digest` binds schema version, request ID, nonce, and intent; substitution is rejected in unit tests and checked during fresh-process readback. |
| Policy and capability binding | VERIFIED | Signed policy digest is compared with the loaded policy/capability contract; mismatched policy digest is denied by the authority tests. |
| Expiry, instance, nonce, and replay enforcement | VERIFIED | Authority tests cover expiry, wrong instance, nonce mismatch, replay, and tampered replay-ledger rejection. |
| Fixed actuator and observer subprocesses | PARTIAL | Only the fixed witness action is wired and subprocess outputs are bounded; both children still run as the same OS user without an enforced sandbox boundary. |
| Observer identity independence | MISSING | The observer is a separate process on the same host/user; independent identity is explicitly false in receipts and E2E proof. |
| Bound receipt and local graph admission | PARTIAL | Receipt and local file graph are checked and recontacted; neither is institutional SELFGRAPH admission, and local owner-level tampering is not prevented by an external authority. |
| Service lifecycle and health | VERIFIED | Unit/fault tests, isolated child-service E2E, CLI lifecycle, and the current-user LaunchAgent were verified. The LaunchAgent is READY, completed the signed action, gracefully stopped and KeepAlive-restarted with a new PID/boot ID, recontacted persisted evidence, rejected replay, and remains resident. |
| Current-user macOS LaunchAgent | VERIFIED | `com.ourself.core.ourselfd` is loaded from `~/Library/LaunchAgents/com.ourself.core.ourselfd.plist`; the local receipt is `state/launchd-resident-v1/launchd-receipt.json` (SHA-256 `6a6ae69f7ab936d6fec34c19b587aa176e1819f88ab907740f73a05b34bfc030`). This is host-local evidence, not portable setup or production assurance. |
| Production issuer identity and key custody | MISSING | No governed production issuer or key-management/rotation mechanism is provisioned. E2E uses an `EPHEMERAL_TEST_ONLY` key. |
| OS-level isolation and production deployment hardening | MISSING | The current-user LaunchAgent provides local restart supervision, but same-user process boundaries are not a security sandbox and do not establish a production service identity or key custody. |
| Institutional SELFGRAPH connection/admission | MISSING | The implemented adapter writes only local files and reports `institutional_selfgraph: false`. |
| Webhook ingress | MISSING | No `selfwebhook/` implementation exists in this checkout. |

The E2E artifacts under ignored `ourselfd/state/e2e-*` roots and the
LaunchAgent receipt under `ourselfd/state/launchd-resident-v1/` are local
mechanism evidence only. They do not establish production authority,
independent witnessing, external graph admission, or cross-host recovery.