import { digestJson } from "../protocol/canonical.mjs";
import { verifyReceipt } from "../receipts/receipt.mjs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { writeExclusiveJson } from "../service/state.mjs";
import { deny } from "../security/errors.mjs";

const GRAPH_STATES = [
  "DECLARED",
  "OBSERVED",
  "VERIFIED",
  "AUTHORIZED",
  "ACTUATABLE",
  "EXECUTED",
  "EFFECTIVE",
  "WITNESSED",
  "ADMITTED"
];

export async function admitTransition(stateRoot, {
  request,
  authorization,
  capability,
  actuator,
  observation,
  receipt,
  receiptPath,
  prestateDigest,
  poststateDigest
}) {
  if (
    !observation.verified ||
    observation.independent_identity !== false ||
    !verifyReceipt(receipt) ||
    receipt.moat?.contract_version !== "1.0.0" ||
    receipt.moat?.access_model !== "POSSIBILITY_MEMBRANE" ||
    receipt.moat?.capability_boundary !== "DEFAULT_DENY" ||
    receipt.moat?.authorization_temporal !== "BOUNDED" ||
    receipt.moat?.crossing_evidence !== "PROCESS_OBSERVATION_MATCHED" ||
    receipt.moat?.admission_mutation !== "LOCAL_GRAPH_ADMISSION_REQUIRED" ||
    receipt.moat?.custody !== "RECEIPT_PERSISTED_AND_RECONTACTED"
  ) {
    deny("GRAPH_PREDECESSOR_EVIDENCE_MISSING", 409);
  }
  const receiptBytes = await readFile(path.join(stateRoot, receiptPath));
  if (digestJson(JSON.parse(receiptBytes.toString("utf8"))) !== digestJson(receipt)) {
    deny("GRAPH_RECEIPT_RECONTACT_FAILED", 409);
  }
  const graphAdmission = {
    schema_version: 1,
    adapter: "LOCAL_FILE_ADAPTER",
    institutional_selfgraph: false,
    admission_id: authorization.authorization_id,
    admitted_at: new Date().toISOString(),
    classification: "LOCAL_ADAPTER_ADMITTED",
    moat: {
      contract_version: receipt.moat?.contract_version ?? null,
      access_model: receipt.moat?.access_model ?? null,
      transition: "ACCESS_TO_POSSIBILITY",
      identity_continuity: receipt.moat?.identity_continuity ?? null,
      action_binding: receipt.moat?.action_binding ?? null,
      capability_boundary: receipt.moat?.capability_boundary ?? null,
      authorization_temporal: receipt.moat?.authorization_temporal ?? null,
      crossing_evidence: receipt.moat?.crossing_evidence ?? null,
      admission_mutation: receipt.moat?.admission_mutation ?? null,
      custody: receipt.moat?.custody ?? null
    },
    predecessor_evidence: {
      authorization_id: authorization.authorization_id,
      authorization_digest: receipt.authorization_digest,
      request_id: request.request_id,
      intent_id: request.intent.intent_id,
      policy_digest: receipt.policy_digest,
      receipt_hash: receipt.receipt_hash,
      receipt_path: receiptPath,
      observer_verified: true,
      observer_identity_independent: false,
      prestate_digest: prestateDigest,
      poststate_digest: poststateDigest
    },
    entities: [
      { type: "Reality", id: "local-mac", state: "OBSERVED" },
      { type: "Instance", id: authorization.instance_id, state: "VERIFIED" },
      { type: "Intent", id: request.intent.intent_id, state: "DECLARED" },
      { type: "Authorization", id: authorization.authorization_id, state: "AUTHORIZED" },
      { type: "Capability", id: capability.capability_id, state: "ACTUATABLE" },
      { type: "Transition", id: request.request_id, state: "EXECUTED" },
      { type: "Actuator", id: capability.actuator, state: "EXECUTED" },
      { type: "Observation", id: request.request_id, state: "VERIFIED" },
      { type: "Effect", id: request.intent.parameters.witness_id, state: "EFFECTIVE" },
      { type: "Evidence", id: receipt.receipt_hash, state: "WITNESSED" },
      { type: "Receipt", id: receipt.receipt_hash, state: "VERIFIED" },
      { type: "Admission", id: authorization.authorization_id, state: "ADMITTED" },
      { type: "Recontact", id: request.request_id, state: "DECLARED" }
    ],
    graph_states: GRAPH_STATES,
    evidence_gate: "Local adapter verified predecessor records and receipt hash before local admission.",
    admission_boundary: "LOCAL_ONLY_NOT_INSTITUTIONAL_SELFGRAPH"
  };
  const persisted = await writeExclusiveJson(
    stateRoot,
    `graph/admissions/${authorization.authorization_id}.json`,
    graphAdmission
  );
  return {
    path: `graph/admissions/${authorization.authorization_id}.json`,
    digest: digestJson(graphAdmission),
    byte_length: persisted.bytes.byteLength,
    graphAdmission
  };
}

export async function recordRecontact(stateRoot, recontact) {
  const relativePath = `graph/recontacts/${recontact.request_id}.json`;
  await writeExclusiveJson(stateRoot, relativePath, recontact);
  return relativePath;
}