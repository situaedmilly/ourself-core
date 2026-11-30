# GitHub OIDC / Sigstore Provenance Witness

Status: WORKFLOW COMMITTED AND PUSHED · GITHUB JOB BLOCKED BEFORE START BY ACCOUNT BILLING LOCK

## Purpose

Replace a dedicated GitHub App credential for the narrow task of independently attesting repository artifact provenance. The workflow uses GitHub Actions workload identity (OIDC) and GitHub artifact attestations backed by Sigstore.

## Observed prerequisites

- Repository: public GitHub repository `situaedmilly/ourself-core`.
- GitHub Actions: enabled.
- Allowed actions: all.
- Default workflow token permissions: read-only.
- Workflow-specific permissions can be declared as `id-token: write` and `attestations: write`.
- GitHub CLI is authenticated locally, but its interactive personal token is not used by the workflow.
- Pinned action revisions were retrieved from GitHub:
  - actions/checkout: `11d5960a326750d5838078e36cf38b85af677262`
  - actions/setup-node: `49933ea5288caeca8642d1e84afbd3f7d6820020`
  - actions/setup-python: `a26af69be951a213d495a4c3e4e4022e16d87065`
  - actions/attest-build-provenance: `e8998f949152b193b063cb0ec769d69d929409be`

## Workflow behavior

1. Runs on a push affecting source, schemas, research/authority instances, documentation, tests, or by workflow dispatch. Instance-only and receipt-only changes are excluded to prevent evidence-only reruns; use `workflow_dispatch` when those changes specifically require a new attestation.
2. Runs Node verifier/replay tests.
3. Runs Python conformance tests.
4. Compiles Draft 2020-12 schemas and validates research/authority/development instances.
5. Creates a deterministic evidence archive.
6. Requests a GitHub OIDC-backed Sigstore provenance attestation for that archive.
7. Publishes the attestation to the repository's GitHub artifact attestation service.

## Scope and limitations

This is a service-independent witness of repository workflow identity and artifact provenance, not an independent human custodian, not a SELFPI endpoint certificate, not a root authority for OURSELF runtime operations, and not proof that a local Mac/Pi process executed.

It does not require a long-lived GitHub App private key or a manually stored GitHub token. GitHub issues the workflow identity and short-lived token at runtime.

The workflow was committed and pushed to branch `thirdeye/selftelligence-remediation-20261130` at commit `03df1c2d833082fa758cc8342fc427d3bc8780eb`. GitHub created runs `46450866446`, `46451913426`, `46452266477`, and `46452577224`, but none of the jobs started. The check-run annotation explicitly states: `The job was not started because your account is locked due to a billing issue.` Both jobs have zero steps; no runner started, no OIDC token was issued, and no attestation was created. All four check-run annotations repeated the same billing-lock message.

After an authorized billing administrator resolves the lock, rerun the latest workflow after unlock (currently `46452577224`). A successful attestation can satisfy the repository-artifact provenance/witness lane. It cannot satisfy the independent certifier, physical endpoint identity, jurisdiction, human custody, or runtime decision-signing lanes.
