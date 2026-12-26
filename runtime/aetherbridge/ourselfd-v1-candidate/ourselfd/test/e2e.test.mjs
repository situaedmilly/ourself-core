import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { lstat, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { canonicalJson, digestJson } from "../protocol/canonical.mjs";
import { withoutSignature } from "../protocol/canonical.mjs";
import { authorizationRequestDigest } from "../security/authorization.mjs";
import {
  ensureLayout,
  loadInstance,
  readJsonl,
  writeExclusiveJson
} from "../service/state.mjs";
import { loadConfiguration } from "../service/execution.mjs";

const TEST_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const OURSELFD_DIRECTORY = path.resolve(TEST_DIRECTORY, "..");
const SERVICE_PATH = path.join(OURSELFD_DIRECTORY, "service", "server.mjs");
const CHECKER_PATH = path.join(TEST_DIRECTORY, "recontact-check.mjs");
const E2E_PARENT = path.join(OURSELFD_DIRECTORY, "state");
const TEST_ISSUER = "ephemeral-ourselfd-e2e-issuer";
const TEST_SUBJECT = "bounded-e2e-subject";

function spawnService(stateRoot) {
  const child = spawn(process.execPath, [SERVICE_PATH], {
    shell: false,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      LANG: "C",
      OURSELFD_STATE_ROOT: stateRoot
    }
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => {
    stdout = `${stdout}${chunk}`.slice(-16384);
  });
  child.stderr.setEncoding("utf8").on("data", (chunk) => {
    stderr = `${stderr}${chunk}`.slice(-16384);
  });
  const exited = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code, signal) => resolve({ code, signal }));
  });
  return { child, exited, getOutput: () => ({ stdout, stderr }) };
}

async function waitForReady(stateRoot, serviceProcess) {
  const deadline = Date.now() + 10000;
  let lastError = "runtime state not ready";
  while (Date.now() < deadline) {
    if (serviceProcess.child.exitCode !== null) {
      throw new Error(`SERVICE_EXITED:${JSON.stringify(serviceProcess.getOutput())}`);
    }
    try {
      const runtime = JSON.parse(await readFile(path.join(stateRoot, "runtime.json"), "utf8"));
      if (runtime.status === "READY") {
        const response = await fetch(`http://127.0.0.1:${runtime.port}/health`, {
          signal: AbortSignal.timeout(1000)
        });
        const body = await response.json();
        if (
          response.status === 200 &&
          body.code === "SERVICE_READY" &&
          body.result?.service_status === "READY"
        ) {
          return { runtime, health: body };
        }
      } else if (runtime.status === "DEGRADED") {
        throw new Error("SERVICE_DEGRADED");
      }
    } catch (error) {
      lastError = error.message;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`SERVICE_READY_TIMEOUT:${lastError}`);
}

async function post(runtime, route, body, token) {
  const response = await fetch(`http://${runtime.host}:${runtime.port}${route}`, {
    method: "POST",
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(3000)
  });
  return { status: response.status, body: await response.json() };
}

async function postRaw(runtime, route, raw, token) {
  const response = await fetch(`http://${runtime.host}:${runtime.port}${route}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: raw,
    signal: AbortSignal.timeout(3000)
  });
  return { status: response.status, body: await response.json() };
}

async function stopProcess(stateRoot, serviceProcess, runtime) {
  const tokenPath = path.join(stateRoot, "control.token");
  const tokenStat = await lstat(tokenPath);
  assert.ok(tokenStat.isFile() && !tokenStat.isSymbolicLink());
  const token = (await readFile(tokenPath, "utf8")).trim();
  const response = await post(runtime, "/v1/stop", null, token);
  assert.equal(response.status, 202, response.body.code);
  const exit = await Promise.race([
    serviceProcess.exited,
    new Promise((_, reject) => setTimeout(() => reject(new Error("SERVICE_STOP_TIMEOUT")), 8000))
  ]);
  assert.equal(exit.code, 0, JSON.stringify(serviceProcess.getOutput()));
  const finalRuntime = JSON.parse(await readFile(path.join(stateRoot, "runtime.json"), "utf8"));
  assert.equal(finalRuntime.status, "STOPPED");
  return finalRuntime;
}

function makeSignedRequest(instance, configuration, privateKey) {
  const intent = {
    intent_id: randomUUID(),
    action: "CREATE_LOCAL_WITNESS",
    capability: "CREATE_LOCAL_WITNESS",
    parameters: { witness_id: randomUUID() }
  };
  const nonce = randomUUID();
  const now = new Date();
  const authorization = {
    authorization_id: randomUUID(),
    instance_id: instance.instance_id,
    issuer: TEST_ISSUER,
    subject: TEST_SUBJECT,
    intent,
    action: intent.action,
    capability: intent.capability,
    parameters_digest: digestJson(intent.parameters),
    request_digest: "0".repeat(64),
    policy_version: configuration.policy.policy_version,
    policy_digest: configuration.policyDigest,
    issued_at: now.toISOString(),
    expires_at: new Date(now.getTime() + 180_000).toISOString(),
    nonce,
    runtime_identity: {
      endpoint: "http://127.0.0.1/test-fixture",
      pid: process.pid,
      source_sha256: "795dbe44210f9036eb253f48d101edee96bfb52ccf914c65eb0099e22f959c98"
    },
    scope: {
      service: "ourselfd",
      environment: "local",
      instance_id: instance.instance_id,
      capability: intent.capability
    },
    signature: "pending",
    key_id: "ephemeral-e2e-v1"
  };
  const request = {
    schema_version: 1,
    request_id: randomUUID(),
    nonce,
    intent,
    authorization
  };
  authorization.request_digest = authorizationRequestDigest(request);
  authorization.signature = sign(
    null,
    canonicalJson(withoutSignature(authorization)),
    privateKey
  ).toString("base64url");
  return request;
}

function spawnReadback(stateRoot, requestId) {
  const checker = spawn(process.execPath, [CHECKER_PATH, stateRoot, requestId], {
    shell: false,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      LANG: "C"
    }
  });
  const stdout = [];
  const stderr = [];
  checker.stdout.on("data", (chunk) => stdout.push(chunk));
  checker.stderr.on("data", (chunk) => stderr.push(chunk));
  return new Promise((resolve, reject) => {
    checker.once("error", reject);
    checker.once("close", (code, signal) => {
      const out = Buffer.concat(stdout).toString("utf8");
      const err = Buffer.concat(stderr).toString("utf8");
      if (code !== 0) {
        reject(new Error(`FRESH_PROCESS_READBACK_FAILED:${code}:${signal}:${err}`));
        return;
      }
      try {
        resolve(JSON.parse(out));
      } catch (error) {
        reject(new Error(`FRESH_PROCESS_INVALID_OUTPUT:${error.message}:${out}`));
      }
    });
  });
}

test("restarts, recontacts persisted proof, rejects replay, and verifies from a fresh process", {
  timeout: 45000
}, async () => {
  const stateRoot = await ensureLayout(
    path.join(E2E_PARENT, `e2e-${randomUUID()}`)
  );
  const instance = await loadInstance(stateRoot);
  const configuration = await loadConfiguration();
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const issuer = {
    issuer: TEST_ISSUER,
    key_id: "ephemeral-e2e-v1",
    algorithm: "Ed25519",
    public_key_pem: publicKey.export({ type: "spki", format: "pem" }),
    enabled: true,
    classification: "EPHEMERAL_TEST_ONLY",
    allowed_instances: [instance.instance_id],
    allowed_capabilities: ["CREATE_LOCAL_WITNESS"],
    allowed_subjects: [TEST_SUBJECT]
  };
  await writeFile(
    path.join(stateRoot, "trust", "issuers.json"),
    `${JSON.stringify({ schema_version: 1, issuers: [issuer] }, null, 2)}\n`,
    { mode: 0o600 }
  );
  const request = makeSignedRequest(instance, configuration, privateKey);
  const firstProcess = spawnService(stateRoot);
  let secondProcess;

  try {
    const first = await waitForReady(stateRoot, firstProcess);
    const action = await post(first.runtime, "/v1/actions", request);
    assert.equal(action.status, 200, action.body.code);
    assert.equal(action.body.code, "LOCAL_GRAPH_ADMITTED");
    const audit = await readJsonl(stateRoot, "audit.jsonl");
    const crossingTrace = audit.find((row) =>
      row.event === "REQUEST_CROSSING_PROCESS_TRACE" &&
      row.request_id === request.request_id
    );
    assert.ok(crossingTrace);
    assert.equal(crossingTrace.trace.request_id, request.request_id);
    assert.equal(crossingTrace.trace.service.boot_id, first.runtime.boot_id);
    assert.equal(crossingTrace.trace.service.pid, first.runtime.pid);
    assert.equal(crossingTrace.trace.crossing.route, "POST /v1/actions");
    const { audit_hash: auditHash, ...unsignedTrace } = crossingTrace;
    assert.equal(auditHash, digestJson(unsignedTrace));
    if (process.platform === "darwin") {
      assert.equal(crossingTrace.trace.process_observation.status, "MATCHED");
      assert.equal(crossingTrace.trace.process_observation.client_pid, process.pid);
    } else {
      assert.equal(
        crossingTrace.trace.process_observation.correlation,
        "UNSUPPORTED_PLATFORM"
      );
      assert.equal(crossingTrace.trace.process_observation.client_pid, null);
    }
    await stopProcess(stateRoot, firstProcess, first.runtime);

    secondProcess = spawnService(stateRoot);
    const second = await waitForReady(stateRoot, secondProcess);
    assert.equal(second.runtime.instance_id, first.runtime.instance_id);
    assert.notEqual(second.runtime.boot_id, first.runtime.boot_id);
    assert.notEqual(second.runtime.pid, first.runtime.pid);

    const recontact = await post(second.runtime, "/v1/recontact", {
      request_id: request.request_id
    });
    assert.equal(recontact.status, 200, recontact.body.code);
    assert.equal(recontact.body.result.classification, "VERIFIED_LOCAL_PERSISTED_STATE");
    const replay = await post(second.runtime, "/v1/actions", request);
    assert.equal(replay.status, 409);
    assert.equal(replay.body.code, "REPLAYED_AUTHORIZATION");
    await stopProcess(stateRoot, secondProcess, second.runtime);
    secondProcess = null;

    const readback = await spawnReadback(stateRoot, request.request_id);
    assert.equal(readback.classification, "FRESH_PROCESS_LOCAL_READBACK_VERIFIED");
    assert.equal(readback.checker_process_differs_from_service, true);
    assert.equal(readback.identity_independence, "NOT_ESTABLISHED");
    assert.equal(readback.graph.institutional_selfgraph, false);

    const proof = {
      schema_version: 1,
      classification: "LOCAL_E2E_MECHANISM_PROOF",
      created_at: new Date().toISOString(),
      service_version: "1.0.0",
      issuer_classification: "EPHEMERAL_TEST_ONLY",
      private_signing_key_persisted: false,
      request_id: request.request_id,
      instance_id: instance.instance_id,
      first_service_pid: first.runtime.pid,
      first_boot_id: first.runtime.boot_id,
      restarted_service_pid: second.runtime.pid,
      restarted_boot_id: second.runtime.boot_id,
      health_verified_at_both_starts: true,
      action_response: {
        status: action.status,
        code: action.body.code,
        witness_digest: action.body.result.witness_digest,
        receipt_hash: action.body.result.receipt_hash,
        graph_admission_digest: action.body.result.graph_admission_digest
      },
      request_crossing_trace: crossingTrace.trace,
      request_crossing_audit_hash: crossingTrace.audit_hash,
      post_restart_recontact: {
        status: recontact.status,
        classification: recontact.body.result.classification,
        identity_independence: recontact.body.result.identity_independence
      },
      replay_rejection: {
        status: replay.status,
        code: replay.body.code
      },
      fresh_process_readback: readback,
      product_boundaries: {
        same_host_and_os_user: true,
        independent_identity_established: false,
        institutional_selfgraph_admission: false,
        production_authority_provisioned: false
      }
    };
    await writeExclusiveJson(stateRoot, "e2e-proof.json", proof);
    const persistedProof = JSON.parse(await readFile(path.join(stateRoot, "e2e-proof.json"), "utf8"));
    assert.equal(persistedProof.classification, "LOCAL_E2E_MECHANISM_PROOF");
    assert.equal(persistedProof.replay_rejection.code, "REPLAYED_AUTHORIZATION");
  } finally {
    for (const serviceProcess of [firstProcess, secondProcess]) {
      if (serviceProcess && serviceProcess.child.exitCode === null) {
        serviceProcess.child.kill("SIGTERM");
        await Promise.race([
          serviceProcess.exited,
          new Promise((resolve) => setTimeout(resolve, 3000))
        ]);
      }
    }
  }
});

test("rejects duplicate JSON members at HTTP ingress before authorization or effects", {
  timeout: 20000
}, async () => {
  const stateRoot = await ensureLayout(
    path.join(E2E_PARENT, "strict-json-" + randomUUID())
  );
  const instance = await loadInstance(stateRoot);
  const configuration = await loadConfiguration();
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const issuer = {
    issuer: TEST_ISSUER,
    key_id: "ephemeral-e2e-v1",
    algorithm: "Ed25519",
    public_key_pem: publicKey.export({ type: "spki", format: "pem" }),
    enabled: true,
    classification: "EPHEMERAL_TEST_ONLY",
    allowed_instances: [instance.instance_id],
    allowed_capabilities: ["CREATE_LOCAL_WITNESS"],
    allowed_subjects: [TEST_SUBJECT]
  };
  await writeFile(
    path.join(stateRoot, "trust", "issuers.json"),
    JSON.stringify({ schema_version: 1, issuers: [issuer] }, null, 2) + "\n",
    { mode: 0o600 }
  );
  const request = makeSignedRequest(instance, configuration, privateKey);
  const serviceProcess = spawnService(stateRoot);
  let runtime;

  try {
    const ready = await waitForReady(stateRoot, serviceProcess);
    runtime = ready.runtime;

    const topLevelDuplicate = JSON.stringify(request).replace(
      '"request_id":"' + request.request_id + '"',
      '"request_id":"' + request.request_id + '","request_id":"shadow-request"'
    );
    const topLevelResult = await postRaw(runtime, "/v1/actions", topLevelDuplicate);
    assert.equal(topLevelResult.status, 400);
    assert.equal(topLevelResult.body.code, "DUPLICATE_JSON_MEMBER");

    const nestedDuplicate = JSON.stringify(request).replace(
      '"authorization_id":"' + request.authorization.authorization_id + '"',
      '"authorization_id":"' + request.authorization.authorization_id + '","authorization_id":"shadow-authorization"'
    );
    const nestedResult = await postRaw(runtime, "/v1/actions", nestedDuplicate);
    assert.equal(nestedResult.status, 400);
    assert.equal(nestedResult.body.code, "DUPLICATE_JSON_MEMBER");

    const invalidUtf8Result = await postRaw(
      runtime,
      "/v1/actions",
      Buffer.from([0x7b, 0x22, 0x78, 0x22, 0x3a, 0xff, 0x7d])
    );
    assert.equal(invalidUtf8Result.status, 400);
    assert.equal(invalidUtf8Result.body.code, "INVALID_UTF8");

    const bomResult = await postRaw(
      runtime,
      "/v1/actions",
      Buffer.from("\uFEFF{}", "utf8")
    );
    assert.equal(bomResult.status, 400);
    assert.equal(bomResult.body.code, "UTF8_BOM_NOT_ALLOWED");

    const audit = await readJsonl(stateRoot, "audit.jsonl");
    assert.equal(audit.filter(row => row.code === "DUPLICATE_JSON_MEMBER").length, 2);
    assert.equal(audit.filter(row => row.code === "INVALID_UTF8").length, 1);
    assert.equal(audit.filter(row => row.code === "UTF8_BOM_NOT_ALLOWED").length, 1);
    assert.equal((await readdir(path.join(stateRoot, "receipts"))).length, 0);
    await stopProcess(stateRoot, serviceProcess, runtime);
  } finally {
    if (serviceProcess.child.exitCode === null) {
      serviceProcess.child.kill("SIGTERM");
      await Promise.race([
        serviceProcess.exited,
        new Promise(resolve => setTimeout(resolve, 3000))
      ]);
    }
    await rm(stateRoot, { recursive: true, force: true });
  }
});