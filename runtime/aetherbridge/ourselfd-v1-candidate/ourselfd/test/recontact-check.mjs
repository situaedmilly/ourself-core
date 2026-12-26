import { createPublicKey, verify } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { canonicalJson, digestJson, sha256, withoutSignature } from "../protocol/canonical.mjs";

async function readRegularFile(filePath) {
  const stat = await lstat(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("RECONTACT_NOT_REGULAR_FILE");
  return readFile(filePath);
}

async function main([stateRoot, requestId]) {
  if (!stateRoot || !requestId) throw new Error("RECONTACT_CHECK_USAGE");
  const absoluteRoot = path.resolve(stateRoot);
  const transitionRows = (await readFile(
    path.join(absoluteRoot, "transition-ledger.jsonl"),
    "utf8"
  )).trim().split("\n").filter(Boolean).map((row) => JSON.parse(row));
  const transition = transitionRows.findLast(
    (row) => row.request_id === requestId && row.status === "ADMITTED"
  );
  if (!transition) throw new Error("RECONTACT_TRANSITION_MISSING");
  if (
    !/^witnesses\/[0-9a-f-]{36}\.txt$/i.test(transition.witness_path ?? "") ||
    transition.receipt_path !== `receipts/${requestId}.json` ||
    transition.graph_admission_path !==
      `graph/admissions/${transition.authorization_id}.json` ||
    transition.intent_id == null
  ) {
    throw new Error("RECONTACT_PATH_MISMATCH");
  }

  const witnessBytes = await readRegularFile(path.join(absoluteRoot, transition.witness_path));
  const receiptBytes = await readRegularFile(path.join(absoluteRoot, transition.receipt_path));
  const authorizationBytes = await readRegularFile(
    path.join(absoluteRoot, "authorizations", `${transition.authorization_id}.json`)
  );
  const graphBytes = await readRegularFile(
    path.join(absoluteRoot, transition.graph_admission_path)
  );
  const intentBytes = await readRegularFile(
    path.join(absoluteRoot, "intents", `${transition.intent_id}.json`)
  );
  const receipt = JSON.parse(receiptBytes.toString("utf8"));
  const authorization = JSON.parse(authorizationBytes.toString("utf8"));
  const graph = JSON.parse(graphBytes.toString("utf8"));
  const intentRecord = JSON.parse(intentBytes.toString("utf8"));
  const trust = JSON.parse(await readFile(path.join(absoluteRoot, "trust", "issuers.json"), "utf8"));
  const issuer = trust.issuers.find(
    (entry) => entry.issuer === authorization.issuer && entry.key_id === authorization.key_id
  );
  if (!issuer || issuer.enabled !== true || issuer.classification !== "EPHEMERAL_TEST_ONLY") {
    throw new Error("RECONTACT_TEST_ISSUER_MISSING");
  }
  const signatureValid = verify(
    null,
    canonicalJson(withoutSignature(authorization)),
    createPublicKey(issuer.public_key_pem),
    Buffer.from(authorization.signature, "base64url")
  );
  const { receipt_hash: receiptHash, hash_algorithm: hashAlgorithm, ...receiptBase } = receipt;
  const witnessDigest = sha256(witnessBytes);
  const authorizationDigest = sha256(authorizationBytes);
  const graphDigest = digestJson(graph);
  const runtime = JSON.parse(await readFile(path.join(absoluteRoot, "runtime.json"), "utf8"));
  const recontactBytes = await readFile(
    path.join(absoluteRoot, "graph", "recontacts", `${requestId}.json`),
  );
  const recontact = JSON.parse(recontactBytes.toString("utf8"));

  if (
    runtime.status !== "STOPPED" ||
    !signatureValid ||
    receiptHash !== digestJson(receiptBase) ||
    hashAlgorithm !== "SHA-256" ||
    receipt.authorization_digest !== authorizationDigest ||
    authorization.request_digest !== digestJson({
      schema_version: intentRecord.schema_version,
      request_id: requestId,
      nonce: authorization.nonce,
      intent: intentRecord.intent
    }) ||
    receipt.witness_digest !== witnessDigest ||
    receipt.request_id !== requestId ||
    receipt.intent_id !== intentRecord.intent.intent_id ||
    receipt.policy_version !== authorization.policy_version ||
    receipt.policy_digest !== authorization.policy_digest ||
    witnessDigest !== transition.witness_digest ||
    graphDigest !== transition.graph_admission_digest ||
    graph.classification !== "LOCAL_ADAPTER_ADMITTED" ||
    graph.institutional_selfgraph !== false ||
    graph.predecessor_evidence?.receipt_hash !== receiptHash ||
    intentRecord.request_id !== requestId ||
    intentRecord.intent_digest !== digestJson(intentRecord.intent) ||
    digestJson(intentRecord.intent) !== digestJson(authorization.intent) ||
    recontact.classification !== "VERIFIED_LOCAL_PERSISTED_STATE" ||
    recontact.receipt_hash !== receiptHash ||
    recontact.graph_admission_digest !== graphDigest
  ) {
    throw new Error("RECONTACT_INTEGRITY_FAILURE");
  }

  process.stdout.write(`${JSON.stringify({
    classification: "FRESH_PROCESS_LOCAL_READBACK_VERIFIED",
    checker_pid: process.pid,
    service_pid: runtime.pid,
    checker_process_differs_from_service: process.pid !== runtime.pid,
    identity_independence: "NOT_ESTABLISHED",
    runtime_status: runtime.status,
    request_id: requestId,
    instance_id: authorization.instance_id,
    witness: {
      path: transition.witness_path,
      byte_length: witnessBytes.byteLength,
      sha256: witnessDigest
    },
    authorization: {
      path: `authorizations/${transition.authorization_id}.json`,
      byte_length: authorizationBytes.byteLength,
      sha256: authorizationDigest,
      signature_verified: signatureValid,
      issuer_classification: issuer.classification
    },
    receipt: {
      path: transition.receipt_path,
      byte_length: receiptBytes.byteLength,
      sha256: sha256(receiptBytes),
      receipt_hash: receiptHash
    },
    graph: {
      path: transition.graph_admission_path,
      byte_length: graphBytes.byteLength,
      sha256: graphDigest,
      adapter: graph.adapter,
      institutional_selfgraph: graph.institutional_selfgraph
    },
    recontact: {
      path: `graph/recontacts/${requestId}.json`,
      byte_length: recontactBytes.byteLength,
      classification: recontact.classification
    }
  })}\n`);
}

main(process.argv.slice(2)).catch((error) => {
  process.stderr.write(`${JSON.stringify({
    classification: "FAILED",
    code: error.code ?? error.message ?? "RECONTACT_CHECK_FAILED",
    message: error.message
  })}\n`);
  process.exitCode = 1;
});