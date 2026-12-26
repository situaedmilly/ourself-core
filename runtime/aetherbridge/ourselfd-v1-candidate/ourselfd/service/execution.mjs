import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { digestJson, sha256 } from "../protocol/canonical.mjs";
import { verifyAuthorization } from "../security/authorization.mjs";
import { deny, ServiceError } from "../security/errors.mjs";
import {
  appendJsonl,
  readJsonl,
  writeExclusiveJson
} from "./state.mjs";
import { createReceipt, persistReceipt, verifyReceipt } from "../receipts/receipt.mjs";
import { admitTransition, recordRecontact } from "../graph/selfgraph.mjs";

const SERVICE_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const OURSELFD_DIRECTORY = path.resolve(SERVICE_DIRECTORY, "..");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const WITNESS_CONTENT = Buffer.from("OURSELF LOCAL EXECUTION WITNESS\n", "utf8");

function fail(code, status = 500) {
  throw new ServiceError(code, status);
}

async function readJson(filePath) {
  return JSON.parse(await readFile(filePath, "utf8"));
}

function assertPolicy(policy) {
  if (
    policy?.policy_version !== "1.0.0" ||
    policy.host !== "127.0.0.1" ||
    !Number.isInteger(policy.max_authorization_lifetime_seconds) ||
    policy.max_authorization_lifetime_seconds < 1 ||
    policy.max_authorization_lifetime_seconds > 300 ||
    !Number.isInteger(policy.max_future_skew_seconds) ||
    policy.max_future_skew_seconds < 0 ||
    policy.max_future_skew_seconds > 30 ||
    !Number.isInteger(policy.max_request_bytes) ||
    policy.max_request_bytes < 512 ||
    policy.max_request_bytes > 65536 ||
    !Number.isInteger(policy.max_child_output_bytes) ||
    policy.max_child_output_bytes < 512 ||
    policy.max_child_output_bytes > 65536 ||
    !Number.isInteger(policy.child_timeout_ms) ||
    policy.child_timeout_ms < 100 ||
    policy.child_timeout_ms > 10000 ||
    policy.allowed_scope?.service !== "ourselfd" ||
    policy.allowed_scope?.environment !== "local" ||
    policy.allowed_scope?.instance_bound !== true ||
    !Array.isArray(policy.capability_ids) ||
    policy.capability_ids.length !== 1 ||
    policy.capability_ids[0] !== "CREATE_LOCAL_WITNESS" ||
    policy.capabilities?.shell !== false ||
    policy.capabilities?.network !== false ||
    policy.capabilities?.arbitrary_paths !== false ||
    policy.capabilities?.arbitrary_payloads !== false ||
    policy.capabilities?.arbitrary_executables !== false ||
    policy.receipt_contract?.version !== "1.0.0" ||
    policy.receipt_contract?.hash !== "SHA-256" ||
    policy.receipt_contract?.requires_separate_observer_process !== true ||
    policy.moat_contract?.version !== "1.0.0" ||
    policy.moat_contract?.access_model !== "POSSIBILITY_MEMBRANE" ||
    policy.moat_contract?.identity_continuity?.required !== true ||
    JSON.stringify(policy.moat_contract?.identity_continuity?.binding) !== JSON.stringify(["pid", "endpoint", "source_sha256"]) ||
    policy.moat_contract?.action_binding?.exact_action !== true ||
    policy.moat_contract?.action_binding?.exact_capability !== true ||
    policy.moat_contract?.action_binding?.exact_intent !== true ||
    policy.moat_contract?.negative_space?.default_deny !== true ||
    policy.moat_contract?.negative_space?.unknown_capability !== "DENY" ||
    policy.moat_contract?.negative_space?.shell !== false ||
    policy.moat_contract?.negative_space?.network !== false ||
    policy.moat_contract?.negative_space?.arbitrary_paths !== false ||
    policy.moat_contract?.negative_space?.arbitrary_payloads !== false ||
    policy.moat_contract?.negative_space?.arbitrary_executables !== false ||
    policy.moat_contract?.authorization_temporal?.bounded !== true ||
    policy.moat_contract?.authorization_temporal?.max_lifetime_seconds !== policy.max_authorization_lifetime_seconds ||
    policy.moat_contract?.crossing_evidence?.required !== true ||
    policy.moat_contract?.crossing_evidence?.matched_pid_required !== true ||
    policy.moat_contract?.admission_mutation?.required !== true ||
    policy.moat_contract?.admission_mutation?.graph_boundary !== "LOCAL_ONLY_NOT_INSTITUTIONAL_SELFGRAPH" ||
    policy.moat_contract?.receipt_custody?.persist_before_graph_admission !== true ||
    policy.moat_contract?.receipt_custody?.recontact_hash_required !== true ||
    policy.moat_contract?.receipt_custody?.no_automatic_destructive_rollback !== true
  ) {
    throw new Error("POLICY_CONFIGURATION_INVALID");
  }
}

function assertCapability(capability) {
  if (
    capability?.capability_id !== "CREATE_LOCAL_WITNESS" ||
    capability.version !== "1.0.0" ||
    capability.risk_class !== "LOCAL_CREATE_ONLY" ||
    capability.actuator !== "filesystem.create_witness" ||
    capability.observer !== "filesystem.observe_witness" ||
    capability.allowed_parameters?.additional_properties !== false ||
    !Array.isArray(capability.allowed_parameters.required) ||
    capability.allowed_parameters.required.length !== 1 ||
    capability.allowed_parameters.required[0] !== "witness_id" ||
    capability.allowed_parameters.witness_id !== "uuid" ||
    !capability.rollback?.strategy ||
    !Array.isArray(capability.evidence_requirements) ||
    capability.evidence_requirements.length === 0
  ) {
    throw new Error("CAPABILITY_CONFIGURATION_INVALID");
  }
}

export async function loadConfiguration() {
  const [policy, registry] = await Promise.all([
    readJson(path.join(OURSELFD_DIRECTORY, "policy", "allowlist.v1.json")),
    readJson(path.join(OURSELFD_DIRECTORY, "capabilities", "registry.v1.json"))
  ]);
  assertPolicy(policy);
  if (
    registry?.registry_version !== "1.0.0" ||
    !Array.isArray(registry.capabilities) ||
    registry.capabilities.length !== 1
  ) {
    throw new Error("CAPABILITY_REGISTRY_INVALID");
  }
  for (const capability of registry.capabilities) assertCapability(capability);
  const capability = registry.capabilities[0];
  const policyDigest = digestJson({
    policy,
    capability_registry_version: registry.registry_version,
    capability
  });
  return {
    policy,
    policyDigest,
    capabilityRegistryVersion: registry.registry_version,
    capabilities: registry.capabilities
  };
}

export function runChild(script, args, timeoutMs, maxBytes) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], {
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "C" }
    });
    const stdout = [];
    const stderr = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let overflow = false;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    const consume = (chunks, chunk, stream) => {
      if (stream === "stdout") stdoutBytes += chunk.byteLength;
      else stderrBytes += chunk.byteLength;
      if (stdoutBytes + stderrBytes > maxBytes) {
        overflow = true;
        child.kill("SIGKILL");
        return;
      }
      chunks.push(chunk);
    };
    child.stdout.on("data", (chunk) => consume(stdout, chunk, "stdout"));
    child.stderr.on("data", (chunk) => consume(stderr, chunk, "stderr"));
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (exitCode, signal) => {
      clearTimeout(timer);
      const out = Buffer.concat(stdout);
      const err = Buffer.concat(stderr);
      const common = {
        exit_code: exitCode,
        signal,
        timed_out: timedOut,
        output_overflow: overflow,
        stdout: out,
        stderr: err,
        stdout_digest: sha256(out),
        stderr_digest: sha256(err)
      };
      if (timedOut || overflow || exitCode !== 0) {
        resolve(common);
        return;
      }
      try {
        resolve({ ...common, result: JSON.parse(out.toString("utf8")) });
      } catch {
        resolve({ ...common, invalid_output: true });
      }
    });
  });
}

export async function appendAudit(stateRoot, record) {
  const rows = await readJsonl(stateRoot, "audit.jsonl");
  let previousHash = null;
  for (let index = 0; index < rows.length; index += 1) {
    const { audit_hash, ...unsigned } = rows[index];
    if (
      rows[index].sequence !== index + 1 ||
      rows[index].previous_hash !== previousHash ||
      typeof audit_hash !== "string" ||
      digestJson(unsigned) !== audit_hash
    ) {
      throw new Error("AUDIT_CHAIN_INVALID");
    }
    previousHash = audit_hash;
  }
  const unsigned = {
    sequence: rows.length + 1,
    previous_hash: previousHash,
    recorded_at: new Date().toISOString(),
    ...record
  };
  const auditRecord = { ...unsigned, audit_hash: digestJson(unsigned) };
  await appendJsonl(stateRoot, "audit.jsonl", auditRecord);
  return auditRecord;
}

async function checkAndReserveReplay(stateRoot, authorization, requestId) {
  const rows = await readJsonl(stateRoot, "authorization-ledger.jsonl");
  let previousHash = null;
  for (let index = 0; index < rows.length; index += 1) {
    const { ledger_hash, ...unsigned } = rows[index];
    if (
      rows[index].sequence !== index + 1 ||
      rows[index].previous_hash !== previousHash ||
      typeof ledger_hash !== "string" ||
      digestJson(unsigned) !== ledger_hash
    ) {
      fail("REPLAY_LEDGER_INVALID", 503);
    }
    previousHash = ledger_hash;
  }
  if (rows.some((row) => row.authorization_id === authorization.authorization_id)) {
    fail("REPLAYED_AUTHORIZATION", 409);
  }
  if (rows.some((row) => row.nonce === authorization.nonce)) {
    fail("REPLAYED_NONCE", 409);
  }
  if (rows.some((row) => row.request_id === requestId)) {
    fail("REPLAYED_REQUEST", 409);
  }
  const unsigned = {
    sequence: rows.length + 1,
    previous_hash: previousHash,
    authorization_id: authorization.authorization_id,
    nonce: authorization.nonce,
    issuer: authorization.issuer,
    key_id: authorization.key_id,
    request_id: requestId,
    expires_at: authorization.expires_at,
    accepted_at: new Date().toISOString(),
    status: "RESERVED"
  };
  const record = { ...unsigned, ledger_hash: digestJson(unsigned) };
  await appendJsonl(stateRoot, "authorization-ledger.jsonl", record);
  return record;
}

async function inspectPrestate(stateRoot, witnessId) {
  const relativePath = `witnesses/${witnessId}.txt`;
  const absolutePath = path.join(stateRoot, relativePath);
  try {
    const stat = await lstat(absolutePath);
    if (!stat.isFile() || stat.isSymbolicLink()) fail("PRECONDITION_FAILED", 409);
    const bytes = await readFile(absolutePath);
    return {
      exists: true,
      path: relativePath,
      sha256: sha256(bytes),
      byte_length: bytes.byteLength
    };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return { exists: false, path: relativePath };
  }
}

function childSucceeded(result, expectedResult) {
  return result.exit_code === 0 &&
    !result.timed_out &&
    !result.output_overflow &&
    !result.invalid_output &&
    result.result?.result === expectedResult;
}

async function recordFailure(stateRoot, transitionStart, status, error, details = {}) {
  const failure = {
    ...transitionStart,
    status,
    action_end: new Date().toISOString(),
    error_code: error?.code ?? error?.message ?? status,
    ...details
  };
  await appendJsonl(stateRoot, "transition-ledger.jsonl", failure);
  await appendAudit(stateRoot, {
    event: status,
    request_id: transitionStart.request_id,
    authorization_id: transitionStart.authorization_id,
    error_code: failure.error_code
  });
  return failure;
}

export async function executeRequest({
  stateRoot,
  instance,
  request,
  configuration,
  bootId,
  callerObservation = null,
  dependencies = {}
}) {
  const { policy, capabilities } = configuration;
  const capability = capabilities.find(
    (entry) => entry.capability_id === request.intent?.capability
  );
  const verified = await verifyAuthorization({
    request,
    instanceId: instance.instance_id,
    policy,
    policyDigest: configuration.policyDigest,
    capability,
    stateRoot,
    callerObservation,
    now: new Date()
  });

  if (
    !capability ||
    capability.actuator !== "filesystem.create_witness" ||
    capability.observer !== "filesystem.observe_witness"
  ) {
    deny("UNKNOWN_ACTUATOR", 503);
  }

  await checkAndReserveReplay(stateRoot, verified.authorization, request.request_id);
  const witnessId = request.intent.parameters.witness_id;
  const prestate = await inspectPrestate(stateRoot, witnessId);
  if (prestate.exists) deny("PRECONDITION_FAILED", 409);

  const authorizationRecord = await writeExclusiveJson(
    stateRoot,
    `authorizations/${verified.authorization.authorization_id}.json`,
    verified.authorization
  );
  const authorizationBytes = authorizationRecord.bytes;
  const intentRecord = {
    schema_version: 1,
    request_id: request.request_id,
    intent: request.intent,
    intent_digest: digestJson(request.intent),
    authorization_digest: sha256(authorizationBytes),
    recorded_at: new Date().toISOString()
  };
  await writeExclusiveJson(
    stateRoot,
    `intents/${request.intent.intent_id}.json`,
    intentRecord
  );

  const prestateDigest = digestJson(prestate);
  const actionStart = new Date().toISOString();
  const transitionStart = {
    request_id: request.request_id,
    intent_id: request.intent.intent_id,
    authorization_id: verified.authorization.authorization_id,
    authorization_digest: sha256(authorizationBytes),
    instance_id: instance.instance_id,
    capability: capability.capability_id,
    status: "ACTUATING",
    action_start: actionStart,
    prestate_digest: prestateDigest
  };
  await appendJsonl(stateRoot, "transition-ledger.jsonl", transitionStart);
  await appendAudit(stateRoot, {
    event: "ACTION_ADMITTED",
    request_id: request.request_id,
    authorization_id: verified.authorization.authorization_id,
    capability: capability.capability_id
  });

  const actuatorPath = path.join(
    OURSELFD_DIRECTORY,
    "actuators",
    "create-local-witness.mjs"
  );
  let actuator;
  try {
    actuator = await (dependencies.runActuator ?? runChild)(
      actuatorPath,
      [stateRoot, witnessId],
      policy.child_timeout_ms,
      policy.max_child_output_bytes
    );
  } catch (error) {
    await recordFailure(stateRoot, transitionStart, "ACTUATOR_FAILURE", error);
    return { status: "FAILED", code: "ACTUATOR_FAILURE", result: null };
  }
  if (!childSucceeded(actuator, "CREATED")) {
    await recordFailure(stateRoot, transitionStart, "ACTUATOR_FAILURE", null, {
      actuator_exit_code: actuator.exit_code,
      actuator_signal: actuator.signal,
      actuator_timed_out: actuator.timed_out,
      actuator_output_overflow: actuator.output_overflow,
      actuator_stdout_digest: actuator.stdout_digest,
      actuator_stderr_digest: actuator.stderr_digest
    });
    return { status: "FAILED", code: "ACTUATOR_FAILURE", result: null };
  }

  const observerPath = path.join(
    OURSELFD_DIRECTORY,
    "observers",
    "filesystem-observer.mjs"
  );
  let observerProcess;
  try {
    observerProcess = await (dependencies.runObserver ?? runChild)(
      observerPath,
      [stateRoot, witnessId],
      policy.child_timeout_ms,
      policy.max_child_output_bytes
    );
  } catch (error) {
    await recordFailure(stateRoot, transitionStart, "OBSERVER_FAILURE", error);
    return { status: "FAILED", code: "OBSERVER_FAILURE", result: null };
  }
  const observed = observerProcess.result;
  if (
    !childSucceeded(observerProcess, "OBSERVED") ||
    observed?.expected_match !== true ||
    observed?.path !== `witnesses/${witnessId}.txt` ||
    observed?.regular_file !== true ||
    observed?.byte_length !== WITNESS_CONTENT.byteLength ||
    !UUID.test(witnessId)
  ) {
    await recordFailure(stateRoot, transitionStart, "OBSERVER_DISAGREEMENT", null, {
      observer_exit_code: observerProcess.exit_code,
      observer_signal: observerProcess.signal,
      observer_stdout_digest: observerProcess.stdout_digest,
      observer_stderr_digest: observerProcess.stderr_digest
    });
    return { status: "FAILED", code: "OBSERVER_DISAGREEMENT", result: null };
  }

  const actionEnd = new Date().toISOString();
  const parametersDigest = digestJson(request.intent.parameters);
  const poststateDigest = digestJson({
    path: observed.path,
    regular_file: observed.regular_file,
    byte_length: observed.byte_length,
    sha256: observed.sha256,
    mode: observed.mode
  });
  const receipt = createReceipt({
    authorization_id: verified.authorization.authorization_id,
    authorization_digest: sha256(authorizationBytes),
    issuer: verified.authorization.issuer,
    key_id: verified.authorization.key_id,
    subject: verified.authorization.subject,
    request_id: request.request_id,
    intent_id: request.intent.intent_id,
    intent_digest: digestJson(request.intent),
    instance_id: instance.instance_id,
    capability: capability.capability_id,
    parameters_digest: parametersDigest,
    policy_version: policy.policy_version,
    policy_digest: configuration.policyDigest,
    moat: {
      contract_version: policy.moat_contract.version,
      access_model: policy.moat_contract.access_model,
      identity_continuity: "BOUND_RUNTIME_IDENTITY",
      action_binding: "EXACT_ACTION_CAPABILITY_INTENT",
      capability_boundary: "DEFAULT_DENY",
      authorization_temporal: "BOUNDED",
      crossing_evidence: "PROCESS_OBSERVATION_MATCHED",
      admission_mutation: "LOCAL_GRAPH_ADMISSION_REQUIRED",
      custody: "RECEIPT_PERSISTED_AND_RECONTACTED"
    },
    service_version: "1.0.0",
    boot_id: bootId,
    action_start: actionStart,
    action_end: actionEnd,
    actuator: {
      executable: process.execPath,
      script: path.relative(OURSELFD_DIRECTORY, actuatorPath),
      process_boundary: "CHILD_PROCESS_SAME_HOST_SAME_OS_USER",
      exit_code: actuator.exit_code,
      signal: actuator.signal,
      stdout_digest: actuator.stdout_digest,
      stderr_digest: actuator.stderr_digest
    },
    prestate_digest: prestateDigest,
    poststate_digest: poststateDigest,
    effect: {
      path: observed.path,
      byte_length: observed.byte_length,
      sha256: observed.sha256,
      mode: observed.mode
    },
    observer_result: {
      process_boundary: "SEPARATE_CHILD_PROCESS_SAME_HOST_SAME_OS_USER",
      independent_identity: false,
      verified: true,
      observer_sha256: observed.sha256,
      observer_stdout_digest: observerProcess.stdout_digest,
      observer_stderr_digest: observerProcess.stderr_digest
    },
    witness_digest: observed.sha256,
    graph: {
      adapter: "LOCAL_FILE_ADAPTER",
      institutional_selfgraph: false
    }
  });

  let receiptResult;
  try {
    receiptResult = await (dependencies.persistReceipt ?? persistReceipt)(stateRoot, receipt);
  } catch (error) {
    await recordFailure(stateRoot, transitionStart, "RECEIPT_PERSISTENCE_FAILED", error);
    return { status: "FAILED", code: "RECEIPT_PERSISTENCE_FAILED", result: null };
  }

  let graphResult;
  try {
    graphResult = await (dependencies.admitTransition ?? admitTransition)(stateRoot, {
      request,
      authorization: verified.authorization,
      capability,
      actuator,
      observation: {
        ...observed,
        verified: true,
        independent_identity: false
      },
      receipt,
      receiptPath: receiptResult.path,
      prestateDigest,
      poststateDigest
    });
  } catch (error) {
    await recordFailure(stateRoot, transitionStart, "GRAPH_ADMISSION_REJECTED", error, {
      receipt_path: receiptResult.path,
      receipt_hash: receipt.receipt_hash
    });
    return { status: "FAILED", code: "GRAPH_ADMISSION_REJECTED", result: null };
  }

  const actionTransition = {
    ...transitionStart,
    status: "ADMITTED",
    action_end: actionEnd,
    prestate_digest: prestateDigest,
    poststate_digest: poststateDigest,
    witness_path: observed.path,
    witness_digest: observed.sha256,
    receipt_path: receiptResult.path,
    receipt_hash: receipt.receipt_hash,
    graph_admission_path: graphResult.path,
    graph_admission_digest: graphResult.digest
  };
  await appendJsonl(stateRoot, "transition-ledger.jsonl", actionTransition);
  await appendAudit(stateRoot, {
    event: "LOCAL_GRAPH_ADMITTED",
    request_id: request.request_id,
    authorization_id: verified.authorization.authorization_id,
    receipt_hash: receipt.receipt_hash,
    graph_admission_digest: graphResult.digest
  });
  return {
    status: "COMPLETED",
    code: "LOCAL_GRAPH_ADMITTED",
    result: {
      authorization_id: verified.authorization.authorization_id,
      authorization_digest: sha256(authorizationBytes),
      authorization_record_path: `authorizations/${verified.authorization.authorization_id}.json`,
      authorization_record_sha256: sha256(authorizationRecord.bytes),
      request_id: request.request_id,
      instance_id: instance.instance_id,
      capability: capability.capability_id,
      witness_path: observed.path,
      witness_digest: observed.sha256,
      poststate_digest: poststateDigest,
      receipt_path: receiptResult.path,
      receipt_hash: receipt.receipt_hash,
      receipt_file_sha256: receiptResult.sha256,
      graph_admission_path: graphResult.path,
      graph_admission_digest: graphResult.digest,
      observer_process_boundary: "SEPARATE_CHILD_PROCESS_SAME_HOST_SAME_OS_USER",
      observer_identity_independent: false,
      institutional_selfgraph_admission: false
    }
  };
}

async function readRegularFile(stateRoot, relativePath) {
  const absolutePath = path.join(stateRoot, relativePath);
  const stat = await lstat(absolutePath);
  if (!stat.isFile() || stat.isSymbolicLink()) fail("RECONTACT_TARGET_UNSAFE", 409);
  return readFile(absolutePath);
}

export async function recontactTransition({ stateRoot, requestId, recontactProcess }) {
  if (!UUID.test(requestId ?? "")) deny("INVALID_REQUEST_ID", 400);
  const transitions = await readJsonl(stateRoot, "transition-ledger.jsonl");
  const transition = transitions.findLast(
    (entry) => entry.request_id === requestId && entry.status === "ADMITTED"
  );
  if (!transition) deny("TRANSITION_NOT_ADMITTED", 404);
  if (
    !/^witnesses\/[0-9a-f-]{36}\.txt$/i.test(transition.witness_path ?? "") ||
    transition.receipt_path !== `receipts/${requestId}.json` ||
    transition.graph_admission_path !==
      `graph/admissions/${transition.authorization_id}.json`
  ) {
    deny("RECONTACT_PATH_MISMATCH", 409);
  }

  const witnessBytes = await readRegularFile(stateRoot, transition.witness_path);
  const witnessDigest = sha256(witnessBytes);
  const receiptBytes = await readRegularFile(stateRoot, transition.receipt_path);
  const receipt = JSON.parse(receiptBytes.toString("utf8"));
  const authorizationBytes = await readRegularFile(
    stateRoot,
    `authorizations/${transition.authorization_id}.json`
  );
  const authorization = JSON.parse(authorizationBytes.toString("utf8"));
  const graphBytes = await readRegularFile(stateRoot, transition.graph_admission_path);
  const graphAdmission = JSON.parse(graphBytes.toString("utf8"));
  const graphDigest = digestJson(graphAdmission);

  if (
    !verifyReceipt(receipt) ||
    receipt.receipt_hash !== transition.receipt_hash ||
    receipt.request_id !== requestId ||
    receipt.authorization_id !== transition.authorization_id ||
    receipt.authorization_digest !== sha256(authorizationBytes) ||
    authorization.authorization_id !== transition.authorization_id ||
    authorization.issuer !== receipt.issuer ||
    authorization.key_id !== receipt.key_id ||
    authorization.subject !== receipt.subject ||
    receipt.witness_digest !== witnessDigest ||
    witnessDigest !== transition.witness_digest ||
    graphAdmission.classification !== "LOCAL_ADAPTER_ADMITTED" ||
    graphAdmission.institutional_selfgraph !== false ||
    graphAdmission.predecessor_evidence?.receipt_hash !== receipt.receipt_hash ||
    graphDigest !== transition.graph_admission_digest
  ) {
    deny("RECONTACT_MISMATCH", 409);
  }
  const result = {
    schema_version: 1,
    request_id: requestId,
    recontacted_at: new Date().toISOString(),
    recontact_process: recontactProcess ?? {
      pid: process.pid,
      boundary: "SERVICE_PROCESS"
    },
    classification: "VERIFIED_LOCAL_PERSISTED_STATE",
    witness_digest: witnessDigest,
    authorization_digest: sha256(authorizationBytes),
    receipt_hash: receipt.receipt_hash,
    graph_admission_digest: graphDigest,
    identity_independence: "NOT_ESTABLISHED",
    institutional_selfgraph_admission: false
  };
  await appendAudit(stateRoot, {
    event: "LOCAL_STATE_RECONTACTED",
    request_id: requestId,
    receipt_hash: receipt.receipt_hash,
    witness_digest: witnessDigest
  });
  const recontactPath = await recordRecontact(stateRoot, result);
  return { ...result, recontact_path: recontactPath, recontact_digest: digestJson(result) };
}