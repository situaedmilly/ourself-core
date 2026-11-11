# OURDATASELFBASE Cognitive Commons Endpoint Registry Receipt

**Receipt ID:** COGCOM-OURDATASELFBASE-REGISTRY-001
**Date:** 2026-11-11
**State:** LOCAL_SOURCE_REGISTRY_VERIFIED; LIVE_ENDPOINT_NOT_ADMITTED
**Authority:** Founder-authorized local drafting and validation only
**Signature:** NONE; this receipt is not an independent witness or admission receipt

## Artifacts

- Endpoint: `governance/cognitive-commons/endpoints/OURDATASELFBASE-GOVERNANCE-ENDPOINT-v1.0.0.json`
- Registry: `governance/cognitive-commons/endpoint-registry.v1.json`
- Endpoint schema: `governance/cognitive-commons/schemas/cognitive-endpoint.v1.schema.json`
- Registry schema: `governance/cognitive-commons/schemas/cognitive-endpoint-registry.v1.schema.json`
- Governance amendment: `governance/cognitive-commons/amendments/OURDATASELFBASE-GOVERNANCE-ENDPOINT-v1.0.0.md`

## Verification

- Cognitive Commons endpoint-validator tests: **11 passed, 0 failed**.
- JSON Schema Draft 2020-12 validation of the endpoint: **PASS**, using Python `jsonschema 4.25.1` `Draft202012Validator` with `FormatChecker`; zero errors.
- JSON Schema Draft 2020-12 validation of the registry: **PASS**, using Python `jsonschema 4.25.1` `Draft202012Validator` with `FormatChecker`; zero errors.
- Endpoint identity status: `PROPOSED`.
- Endpoint status assertion: `DECLARED`.
- Registry entry transport status: `UNRESOLVED`.
- No `transport_bindings` are present.
- Attempted promotion without trusted resolvers remains `UNVERIFIED`; the validator reports unavailable witness, receipt custody, authority, and dispute resolvers.

## Boundary

This receipt proves only that the local endpoint record and registry conform to their schemas and pass the local endpoint-validator tests. It does not prove endpoint identity, transport reachability, Discord binding, production deployment, authority, admission, independent witness, or canonical data access.

The endpoint remains a proposal. No live service or external effect was created.
