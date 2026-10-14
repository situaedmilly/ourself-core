# Copilot Instructions: ourself-core

## Build and Test
- **Test Runner**: Uses Node.js native `node:test` module.
- **Run all tests**: `node --test tests/*.test.ts` (assuming a loader like `tsx` or `ts-node` is configured, or compiled to JS).
- **Run a single test file**: `node --test tests/representation-witness.test.ts`.

## High-Level Architecture
The `ourself-core` repository implements the **Representation Witness** system (v0.1). Its primary purpose is to verify the integrity of "artifacts" (serialized data in JSON or YAML) against a "semantic source" (a `SemanticNode`).

- **Core Logic**: Located in `src/representation-witness.ts`.
- **SemanticNode**: The authoritative definition of an entity, including identity, hierarchy, type, cardinality, authority, jurisdiction, relations, and value.
- **Witnessing Process**:
    1. **Serialization**: Converts a `SemanticNode` into a target format (JSON/YAML) using a specific metadata wrapper (`__ourself`).
    2. **Observation**: Parses an artifact and extracts present properties.
    3. **Verification**: Compares the observed properties against the source.
    4. **Decision**: Results in `ADMIT` (complete & equal), `REJECT` (drift detected), or `REPRESENTATION_INCOMPLETE` (property loss).

## Key Conventions
- **Metadata Wrapper**: All witnessed artifacts must use the `__ourself` key to store semantic metadata.
- **Canonicalization**: The codebase uses a custom `canonical()` function to ensure stable string representations of objects/arrays for hashing and comparison.
- **YAML Subset**: The project implements a bounded YAML subset (not full YAML 1.2) for serialization and parsing.
- **Governance**: The `governance/proof-ledger` directory contains the historical record of "distinctions" and "deltas," treating commits and terminal transcripts as primary witness evidence.
- **Signal Boot**: Follow the directives in `CLAUDE.md` regarding workflow signals; signal labels are for classification and do not obstruct authorized analysis or implementation.
