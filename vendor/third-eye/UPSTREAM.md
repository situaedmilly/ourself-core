# THIRDSERVEREYE vendored verification candidates

Source repository: https://github.com/situaedmilly/ourself-ecosystem-cloud
Source branch: genesis/ourself-social-platform-v0.1

These files are pinned source copies. Vendoring them into OURSELF Core does not change their upstream admission status and does not create a production trust root.

## R3 — Trust and Revocation Plane

| Artifact | Upstream commit | Git blob |
|---|---|---|
| services/social-core/third-eye-trust-revocation-plane.mjs | fe2126cb3d5f1195e08c40e9b565635763d07427 | cd8a6f13888c9a271d75bb075a3934a6a119b31b |
| services/social-core/test/third-eye-trust-revocation-plane.test.mjs | 575d802d3c614a1c5207cc84197085a5077454d9 | cc84796d4abf186e2af5d0578b78f126ee592951 |
| services/social-core/contracts/THIRDSERVEREYE-TRUST-REVOCATION-PLANE-R3-v0.1.md | 7d326e4886d72251638e96fe9614bb13e8cc3c16 | b115e47f5bc33ee98119287242701999fa747125 |

## R5 — Protected Typed Verification

| Artifact | Upstream commit | Git blob |
|---|---|---|
| services/social-core/third-eye-protected-verification.mjs | d90e403657dc9ad285da932bad2b0feadf3601e5 | 6f22f4488726b339dd0d701fd7df40ef57e8f0b7 |
| services/social-core/test/third-eye-protected-verification.test.mjs | 6247a3e565ceeb5d10871b95c1b9257f1c472c7e | c7270e30f8fe4a7301ff46bdc50d5b9b5f3da968 |
| services/social-core/contracts/THIRDSERVEREYE-PROTECTED-VERIFICATION-R5-v0.1.md | 1919308d94a8cbc6f0eed98a2539109939c66851 | e8c10a8f3a8109dc3220c8b27a9f8dba595aba3d |

## Admission boundary

- R3 verifies candidate trust snapshots and revocation state against injected signature, monotonic-anchor, recontact, and independent-witness dependencies. Its result is candidate verification, not OSOS admission.
- R5 protects typed verification results with an in-process WeakMap brand, exact request binding, attestation verification, nonce consumption, and replay protection. Its result is evidence-only: admission is NOT_CREATED, actuation is NONE, and effect is NOT_ASSERTED.
- The communications bridge composes R3 and R5 but requires a separately injected OSOS admission issuer. It fails closed when that issuer or any trust dependency is absent.
- No production signing keys, issuer registry, nonce database, independent witness service, or OSOS admission issuer is vendored here.
- Tests use explicit doubles and synthetic evidence. They prove adapter behavior, not institutional authority or production readiness.
