import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateCognitiveEndpoint } from "../../src/cognitive-commons/endpoint-validator.mjs";

const endpointPath = new URL("../../governance/cognitive-commons/endpoints/OURDATASELFBASE-GOVERNANCE-ENDPOINT-v1.0.0.json", import.meta.url);
const schemaPath = new URL("../../governance/cognitive-commons/schemas/cognitive-endpoint.v1.schema.json", import.meta.url);
const registryPath = new URL("../../governance/cognitive-commons/endpoint-registry.v1.json", import.meta.url);
const registrySchemaPath = new URL("../../governance/cognitive-commons/schemas/cognitive-endpoint-registry.v1.schema.json", import.meta.url);
const endpoint = JSON.parse(readFileSync(endpointPath, "utf8"));
const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
const registry = JSON.parse(readFileSync(registryPath, "utf8"));
const registrySchema = JSON.parse(readFileSync(registrySchemaPath, "utf8"));

test("OURDATASELFBASE endpoint is a schema-shaped proposed governance endpoint", () => {
  for (const key of schema.required) assert.ok(key in endpoint, `missing ${key}`);
  for (const key of Object.keys(endpoint)) assert.ok(key in schema.properties, `unknown ${key}`);
  assert.equal(endpoint.endpoint_key, "ourdata-selfbase.governance");
  assert.equal(endpoint.primary_cognition, "GOVERNANCE");
  assert.equal(endpoint.identity_status, "PROPOSED");
  assert.equal(endpoint.status_assertion.claim_level, "DECLARED");
  assert.equal(endpoint.registry_reference, "governance/cognitive-commons/endpoint-registry.v1.json");
  assert.equal("transport_bindings" in endpoint, false);
  assert.deepEqual(validateCognitiveEndpoint(endpoint), { status: "ACCEPTED", errors: [], unresolved: [] });
});

test("OURDATASELFBASE proposed endpoint is present in the versioned endpoint registry", () => {
  for (const key of registrySchema.required) assert.ok(key in registry, `registry missing ${key}`);
  for (const key of Object.keys(registry)) assert.ok(key in registrySchema.properties, `unknown registry field ${key}`);
  assert.equal(registry.schema, "ourself.cognitive-endpoint-registry.v1");
  assert.equal(registry.status_assertion.claim_level, "DECLARED");
  const entry = registry.entries.find(item => item.endpoint_id === endpoint.endpoint_id);
  assert.ok(entry);
  assert.deepEqual(entry, {
    endpoint_key: endpoint.endpoint_key,
    endpoint_id: endpoint.endpoint_id,
    record_path: "governance/cognitive-commons/endpoints/OURDATASELFBASE-GOVERNANCE-ENDPOINT-v1.0.0.json",
    identity_status: "PROPOSED",
    transport_status: "UNRESOLVED",
    claim_level: "DECLARED",
  });
});

test("OURDATASELFBASE endpoint cannot be promoted to ADMITTED without trusted resolvers", () => {
  const proposed = {
    ...endpoint,
    identity_status: "ADMITTED",
    identity_verification_receipt: "receipt:identity",
    admission_receipt: "receipt:admission",
    status_assertion: {
      claim_level: "ADMITTED",
      evidence_refs: ["evidence:identity", "evidence:admission"],
      witness_endpoint_id: "urn:ourself:endpoint:independent-witness:v1",
      witness_receipt_ref: "receipt:witness",
      adjudication_ref: "dispute:ourdata-selfbase",
    },
    transition_history: [
      { from_status: null, to_status: "PROPOSED", authority: "FOUNDER", evidence_refs: ["evidence:proposal"], occurred_at: endpoint.created_at, receipt_id: "receipt:proposal" },
      { from_status: "PROPOSED", to_status: "ADMITTED", authority: "OURSELF_CORE_AUTHORITY", evidence_refs: ["evidence:admission"], occurred_at: endpoint.created_at, receipt_id: "receipt:admission" },
    ],
  };
  const result = validateCognitiveEndpoint(proposed);
  assert.equal(result.status, "UNVERIFIED");
  assert.ok(result.unresolved.includes("WITNESS_REGISTRY_UNAVAILABLE"));
  assert.ok(result.unresolved.includes("RECEIPT_CUSTODY_UNAVAILABLE"));
  assert.ok(result.unresolved.includes("AUTHORITY_REGISTRY_UNAVAILABLE"));
  assert.ok(result.unresolved.includes("DISPUTE_REGISTRY_UNAVAILABLE"));
});
