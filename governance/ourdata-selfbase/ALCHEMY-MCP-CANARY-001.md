# ALCHEMY THIRDEYE OURDATASELFBASE MCP Binding Receipt

**Receipt ID:** ALCHEMY-OURDATASELFBASE-MCP-CANARY-001
**Generation:** gen-20261111T163924-afdb7c
**Model:** alchemy-thirdeye:latest
**Observed:** 2026-11-11T16:39:39.648746Z
**Receipt class:** local orchestration observation; unsigned; not an independent witness

## Execution boundary

- Outer tool allowlist: `ourself_mcp_call` only.
- Nested OURSELFMCP allowlist: `ourdata_envelope_validate`, `ourdata_transition_journal_validate` only.
- Thinking disabled for bounded tool routing.
- Maximum generated tokens per model step: 512.
- Maximum orchestration steps: 3.
- No file-write, AST, compile, memory-write, admission, or storage tool was exposed to this generation.

## Observed calls

| Tool | MCP call | Validator result | Authority | Effect |
|---|---|---|---|---|
| `ourdata_envelope_validate` | SUCCESS | REJECTED (intentionally invalid envelope) | false | no canonical mutation |
| `ourdata_transition_journal_validate` | SUCCESS | REJECTED (empty event array) | false | no journal persistence |

The envelope validator returned schema digest `a15c868cfeacba05dc46e69611fa6e4a453d25dc0a7235084dec394d20acd70e` and `canonical_mutation=false`. The transition validator returned `journal_persisted=false`, `authority_granted=false`, and rejected the empty array.

Both tool results reported ProcessorControlPlane available and bound to the local OURPROCESSORSELF MCP server.

## Evidence

- Console output: `/tmp/alchemy_ourdata_mcp_canary2.out`
- Console output SHA-256: `56a98c89d27de3d4c316f16269e567144739bedc4c41e902cffa2992b5ad9b04`
- Telemetry ledger: `alchemy_thirdeye/telemetry.sqlite3`
- Generation event sequence: telemetry event IDs 67–70 — initial model response, two `ourself_mcp_call` successes, final model response.
- No other tool was called by this generation.

## Interpretation

This proves that the bounded local ALCHEMY orchestrator can expose only the two named read-only OURDATASELFBASE tools and invoke them through OURSELFMCP. The negative inputs correctly failed closed. ALCHEMY's explanation that authority was withheld because validation failed is imprecise: `authority_granted=false` is an invariant of this validator, including on valid inputs. Likewise, `journal_persisted=false` means persistence is not part of this read-only tool; no persistence attempt occurred.

It does not prove valid-envelope acceptance, persistent journal behavior, external storage, authority, admission, independent custody, independent witness, or global REALISELF. The SQLite telemetry write is operational telemetry, not canonical memory.
