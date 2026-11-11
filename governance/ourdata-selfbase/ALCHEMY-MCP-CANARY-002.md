# ALCHEMY THIRDEYE OURDATASELFBASE MCP Canary 002

**Receipt ID:** ALCHEMY-OURDATASELFBASE-MCP-CANARY-002
**Generation:** `gen-20261111T164349-28c985`
**Model:** `alchemy-thirdeye:latest`
**Observed:** 2026-11-11T16:43:54.384737Z–16:44:03.058262Z
**Class:** local model/orchestrator evidence; not an independent audit, authority, or witness

## Bounded execution

- Outer allowlist: `ourself_mcp_call` only.
- Nested allowlist: `ourdata_envelope_validate`, `ourdata_transition_journal_validate` only.
- No write, filesystem, admission, storage, or external-effect tools exposed.
- Both model-generated calls completed through the local OURSELFMCP server.
- ALCHEMY's tool outputs and model response were captured in local telemetry/trace; no production mutation occurred.

## Exact negative-test results

| Read-only tool | Input | MCP call | Validator result |
|---|---|---|---|
| `ourdata_envelope_validate` | `{"envelope":{"schema":"invalid"}}` | SUCCESS | REJECTED |
| `ourdata_transition_journal_validate` | `{"events":[]}` | SUCCESS | REJECTED |

Envelope validator:
- Processor binding available: `true`
- Source: `OURPROCESSORSELF/mcp/processor-control-plane.mjs`
- Schema SHA-256: `a15c868cfeacba05dc46e69611fa6e4a453d25dc0a7235084dec394d20acd70e`
- Payload verification: `NOT_CHECKED`
- Authority granted: `false`
- Admission attempted: `false`
- Canonical mutation: `false`
- External effect: `false`

Transition-journal validator:
- Processor binding available: `true`
- Source: `OURPROCESSORSELF/mcp/processor-control-plane.mjs`
- Result: `REJECTED`
- Error: `journal:NONEMPTY_EVENT_ARRAY_REQUIRED`
- Authority granted: `false`
- Admission attempted: `false`
- Journal persisted: `false`
- External effect: `false`

## ALCHEMY review conclusion

ALCHEMY characterized the validator as supplied-input structural validation, not authority. It identified unresolved reference resolution and the absence of independently verifiable custody/witnessing as the primary residual gaps. It recommended an external reference resolver for receipt/witness dependencies and an independent custody verification mechanism.

This is a local Qwen model review. It is not a human audit, independent witness, custody attestation, or admission decision.

## Disposition

The negative tests prove fail-closed behavior for the two deliberately invalid inputs and the local MCP-to-ProcessorControlPlane binding. They do not prove acceptance of a valid production journal, persistent append-only storage, compare-and-swap, signer isolation, independent custody, independent witness, or REALISELF.
