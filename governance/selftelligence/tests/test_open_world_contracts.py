import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCHEMAS = ROOT / "schemas"
INSTANCES = ROOT / "instances"


class OpenWorldContractTests(unittest.TestCase):
    def load(self, path):
        with path.open(encoding="utf-8") as handle:
            return json.load(handle)

    def test_all_schema_documents_are_valid_json(self):
        schemas = sorted(SCHEMAS.glob("*.schema.json"))
        self.assertGreaterEqual(len(schemas), 6)
        for path in schemas:
            with self.subTest(path=path.name):
                schema = self.load(path)
                self.assertEqual(schema["$schema"], "https://json-schema.org/draft/2020-12/schema")
                self.assertEqual(schema["type"], "object")

    def test_open_world_schemas_do_not_impose_collection_or_property_caps(self):
        for path in sorted(SCHEMAS.glob("*.schema.json")):
            schema = self.load(path)
            serialized = json.dumps(schema)
            self.assertNotIn('"maxItems"', serialized, path.name)
            self.assertNotIn('"maxProperties"', serialized, path.name)
            self.assertNotIn('"enum"', serialized, path.name)

    def test_object_envelope_accepts_unrecognized_object_type_by_design(self):
        schema = self.load(SCHEMAS / "selftelligence-object.v1.schema.json")
        self.assertNotIn("enum", schema["properties"]["object_type"])
        self.assertTrue(schema["additionalProperties"])

    def test_authority_contract_requires_scope_and_evidence(self):
        schema = self.load(SCHEMAS / "selfauthority-grant.v1.schema.json")
        required = set(schema["required"])
        self.assertTrue({"issuer", "grantee", "jurisdiction", "capabilities", "purpose", "constraints", "evidence"} <= required)

    def test_research_campaign_is_valid_json_and_contains_claim_provenance(self):
        campaign = self.load(INSTANCES / "THIRDEYE-001-BREAKING-THE-HABIT-OF-BEING-YOURSELF.json")
        self.assertEqual(campaign["research_id"], "THIRDEYE-001")
        source_ids = {source["source_id"] for source in campaign["sources"]}
        for claim in campaign["claims"]:
            self.assertTrue(set(claim["source_refs"]) <= source_ids, claim["claim_id"])

    def test_local_nonce_registry_record_is_not_misrepresented_as_independent_custody(self):
        record = self.load(INSTANCES / "DEVELOPSELFMENT-003-LOCAL-NONCE-CUSTODY-PROTOTYPE.json")
        self.assertEqual(record["status"], "LOCAL_DURABLE_PROTOTYPE_TESTED_NOT_CANONICAL_OR_INDEPENDENT")
        self.assertIn("not an independent trust domain", record["limitations"][0])

    def test_authority_verifier_prototype_is_explicitly_not_runtime_bound(self):
        record = self.load(INSTANCES / "DEVELOPSELFMENT-002-TRUSTED-DECISION-VERIFIER-PROTOTYPE.json")
        self.assertEqual(record["status"], "TESTED_PROTOTYPE_NOT_RUNTIME_BOUND")
        self.assertEqual(record["evaluation"][0]["result"], "21/21 PASS")

    def test_local_artifact_witness_receipt_is_explicitly_non_independent(self):
        receipt_path = Path(__file__).resolve().parents[1] / "receipts" / "SELFTELLIGENCE-ARTIFACT-SELF-WITNESS-20261130.json"
        if not receipt_path.exists():
            self.assertTrue((ROOT / "src" / "authority" / "verify-artifact-signature.swift").exists())
            return
        record = self.load(receipt_path)
        self.assertEqual(record["verification"]["result"], "PASS")
        self.assertFalse(record["trust_boundary"]["independent_attestation"])

    def test_public_key_only_artifact_verifier_exists(self):
        verifier = ROOT / "src" / "authority" / "verify-artifact-signature.swift"
        self.assertTrue(verifier.exists())
        self.assertIn("PUBLIC_KEY_ONLY_NO_PRIVATE_KEY_ACCESS", verifier.read_text(encoding="utf-8"))

    def test_secure_enclave_identity_is_endpoint_only_not_root_authority(self):
        record = self.load(INSTANCES / "HW-OURSELFMAC-001-SECURE-ENCLAVE-IDENTITY-20261130.json")
        self.assertEqual(record["status"], "HARDWARE_KEY_CREATED_AND_SELF_TESTED")
        self.assertEqual(record["authority"]["trust_root"], "NOT_A_TRUST_ROOT")

    def test_github_billing_lock_is_recorded_as_pre_runner_blocker(self):
        record = self.load(INSTANCES / "GITHUB-ACTIONS-BILLING-LOCK-20261130.json")
        self.assertEqual(record["status"], "WORKFLOW_JOB_NOT_STARTED_ACCOUNT_BILLING_LOCK")
        self.assertEqual(record["workflow"]["steps"], [])

    def test_pi_recontact_distinguishes_host_reachability_from_management(self):
        record = self.load(INSTANCES / "OURSELFPIMAC-RECONTACT-20261130.json")
        self.assertEqual(record["observations"]["icmp_ping"].split(';')[0], "PASS")
        self.assertEqual(record["observations"]["ssh_tcp_22"], "TIMEOUT")

    def test_remediation_ledger_accounts_for_each_trust_dependency(self):
        record = self.load(INSTANCES / "SELFTELLIGENCE-NEGATIVE-STATE-REMEDIATION-20261130.json")
        ids = {item["id"] for item in record["remediations"]}
        self.assertGreaterEqual(len(ids), 18)
        self.assertIn("NEG-017", ids)

    def test_trust_preflight_records_exact_missing_preimages(self):
        preflight = self.load(INSTANCES / "SELFAUTHORITY-TRUST-BINDING-PREFLIGHT-20261130.json")
        self.assertEqual(preflight["status"], "BLOCKED_BY_MISSING_INDEPENDENT_TRUST_PREIMAGES")
        self.assertEqual(preflight["independent_trust_preimage"]["third_certifier_device"], "NOT_ESTABLISHED")
        self.assertFalse(preflight["root_key_generation"])

    def test_negative_state_remediation_is_individually_tracked(self):
        record = self.load(INSTANCES / "SELFTELLIGENCE-NEGATIVE-STATE-REMEDIATION-20261130.json")
        self.assertEqual(len(record["remediations"]), 21)
        self.assertEqual(record["current_execution"]["mac_secure_enclave_key"], "PROVISIONED_AND_RELOAD_TESTED")

    def test_remediation_development_record_captures_external_dependencies(self):
        record = self.load(INSTANCES / "DEVELOPSELFMENT-004-NEGATIVE-STATE-REMEDIATION.json")
        self.assertEqual(record["status"], "LOCAL_REMEDIATION_EXECUTED_EXTERNAL_TRUST_LANES_REMAIN")
        self.assertGreaterEqual(len(record["external_dependencies_remaining"]), 5)

    def test_development_record_captures_implemented_foundation(self):
        record = self.load(INSTANCES / "DEVELOPSELFMENT-001-SELFTELLIGENCE-FOUNDATION.json")
        self.assertEqual(record["development_id"], "DEVELOPSELFMENT-001-SELFTELLIGENCE-FOUNDATION")
        self.assertGreaterEqual(len(record["work_packages"]), 4)
        self.assertEqual(record["status"], "LOCAL_FOUNDATION_IMPLEMENTED_NOT_RUNTIME_BOUND")

    def test_pipeline_encodes_unbounded_discovery_and_localized_blockers(self):
        pipeline = self.load(ROOT / "THIRDEYE-SELFTELLIGENCE-PIPELINE.v1.json")
        self.assertTrue(pipeline["open_world"]["enabled"])
        self.assertFalse(pipeline["open_world"]["schema_level_maximums"])
        self.assertEqual(pipeline["autonomy"]["blocked_branch_behavior"], "CONTINUE_INDEPENDENT_ADMISSIBLE_BRANCHES")


if __name__ == "__main__":
    unittest.main()
