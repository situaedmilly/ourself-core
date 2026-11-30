# GitHub OIDC / Sigstore Provenance Witness

Status: LOCAL WORKFLOW CANDIDATE CREATED · NOT YET EXECUTED ON GITHUB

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

1. Runs on a push affecting the SELFTELLIGENCE reality or by workflow dispatch.
2. Runs Node verifier/replay tests.
3. Runs Python conformance tests.
4. Compiles Draft 2020-12 schemas and validates research/authority/development instances.
5. Creates a deterministic evidence archive.
6. Requests a GitHub OIDC-backed Sigstore provenance attestation for that archive.
7. Publishes the attestation to the repository's GitHub artifact attestation service.

## Scope and limitations

This is a service-independent witness of repository workflow identity and artifact provenance, not an independent human custodian, not a SELFPI endpoint certificate, not a root authority for OURSELF runtime operations, and not proof that a local Mac/Pi process executed.

It does not require a long-lived GitHub App private key or a manually stored GitHub token. GitHub issues the workflow identity and short-lived token at runtime.

The workflow is a local uncommitted candidate. It has not been pushed, run, or attested. The first live attestation requires the workflow to be committed and pushed to a branch in the repository. No push was performed by this campaign.

A successful attestation can satisfy the repository-artifact provenance/witness lane. It cannot satisfy the independent certifier, physical endpoint identity, jurisdiction, human custody, or runtime decision-signing lanes.
