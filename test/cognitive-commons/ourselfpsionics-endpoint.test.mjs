import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateCognitiveEndpoint } from "../../src/cognitive-commons/endpoint-validator.mjs";

const root = new URL("../../governance/cognitive-commons/", import.meta.url);
const schema = JSON.parse(readFileSync(new URL("schemas/cognitive-endpoint.v1.schema.json", root), "utf8"));
const registry = JSON.parse(readFileSync(new URL("endpoint-registry.v1.json", root), "utf8"));
const record = JSON.parse(readFileSync(new URL("endpoints/OURSELFPSIONICS-INQUIRY-ENDPOINT-v1.0.0.json", root), "utf8"));

test("OURSELFPSIONICS is registered as a proposed endpoint using only existing cognition taxonomy", () => {
  for (const key of schema.required) assert.ok(key in record, `missing ${key}`);
  for (const key of Object.keys(record)) assert.ok(key in schema.properties, `unknown ${key}`);
  assert.ok(schema.properties.primary_cognition.enum.includes(record.primary_cognition));
  for (const capability of record.secondary_capabilities) assert.ok(schema.properties.secondary_capabilities.items.enum.includes(capability));
  assert.equal(record.reality_id, "OURSELFPSIONICS");
  assert.equal(record.identity_status, "PROPOSED");
  assert.equal(record.status_assertion.claim_level, "DECLARED");
  assert.equal(validateCognitiveEndpoint(record).status, "ACCEPTED");
  const entry = registry.entries.find(x => x.endpoint_id === record.endpoint_id);
  assert.ok(entry);
  assert.equal(entry.identity_status, "PROPOSED");
  assert.equal(entry.transport_status, "UNRESOLVED");
  assert.equal(entry.claim_level, "DECLARED");
});

test("OURSELFPSIONICS cannot claim an unratified PSIONICS cognition category", () => {
  const unsupported = { ...record, primary_cognition: "PSIONICS" };
  assert.equal(schema.properties.primary_cognition.enum.includes(unsupported.primary_cognition), false);
  const result = validateCognitiveEndpoint(unsupported);
  assert.equal(result.status, "REJECTED");
  assert.ok(result.errors.some(error => error.code === "PRIMARY_COGNITION_UNSUPPORTED"));
});

test("OURSELFPSIONICS research schema preserves epistemic separation and consent/safety gates", () => {
  const researchSchema = JSON.parse(readFileSync(new URL("../../governance/cognitive-commons/schemas/ourselfpsionics-observation.v0.1.schema.json", import.meta.url), "utf8"));
  const contract = readFileSync(new URL("../../governance/cognitive-commons/reality-contracts/OURSELFPSIONICS-COGNITION-CONTRACT-DRAFT-v0.1.md", import.meta.url), "utf8");
  assert.equal(researchSchema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.equal(researchSchema.properties.reality_id.const, "OURSELFPSIONICS");
  assert.ok(researchSchema.properties.epistemic_class.enum.includes("SUBJECTIVE_REPORT"));
  assert.ok(researchSchema.properties.epistemic_class.enum.includes("MODEL_INTERPRETATION"));
  assert.ok(researchSchema.properties.epistemic_class.enum.includes("INDEPENDENT_REPLICATION"));
  assert.ok(researchSchema.required.includes("evidence_refs"));
  assert.ok(researchSchema.properties.consent.required.includes("status"));
  assert.ok(researchSchema.properties.safety.required.includes("risk_class"));
  assert.ok(contract.includes("PROPOSED_FOR_FOUNDER_RATIFICATION"));
  assert.ok(contract.includes("A model's fluency, confidence, or agreement with the Founder is not evidence."));
  assert.ok(contract.includes("does not assert that telepathy"));
});
