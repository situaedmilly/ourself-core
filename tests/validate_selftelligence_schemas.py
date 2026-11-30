import json
from pathlib import Path

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "governance" / "selftelligence"
SCHEMAS = BASE / "schemas"
INSTANCES = BASE / "instances"

for schema_path in sorted(SCHEMAS.glob("*.schema.json")):
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    print(f"SCHEMA_VALID {schema_path.name}")

pairs = [
    ("selfauthority-grant.v1.schema.json", "SELFAUTHORITY-FOUNDER-EXECUTION-DIRECTIVE-20261130.json"),
    ("research-record.v1.schema.json", "THIRDEYE-001-BREAKING-THE-HABIT-OF-BEING-YOURSELF.json"),
    ("development-record.v1.schema.json", "DEVELOPSELFMENT-001-SELFTELLIGENCE-FOUNDATION.json"),
    ("development-record.v1.schema.json", "DEVELOPSELFMENT-002-TRUSTED-DECISION-VERIFIER-PROTOTYPE.json"),
    ("development-record.v1.schema.json", "DEVELOPSELFMENT-003-LOCAL-NONCE-CUSTODY-PROTOTYPE.json"),
    ("development-record.v1.schema.json", "DEVELOPSELFMENT-004-NEGATIVE-STATE-REMEDIATION.json"),
]

for schema_name, instance_name in pairs:
    schema = json.loads((SCHEMAS / schema_name).read_text(encoding="utf-8"))
    instance = json.loads((INSTANCES / instance_name).read_text(encoding="utf-8"))
    Draft202012Validator(schema).validate(instance)
    print(f"INSTANCE_VALID {instance_name}")

print(f"SCHEMA_COUNT {len(list(SCHEMAS.glob('*.schema.json')))}")
print(f"INSTANCE_COUNT {len(pairs)}")
