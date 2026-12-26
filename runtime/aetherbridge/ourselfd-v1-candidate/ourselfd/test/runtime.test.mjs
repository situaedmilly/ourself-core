import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { canonicalJson, digestJson } from "../protocol/canonical.mjs";
import { withoutSignature } from "../protocol/canonical.mjs";
import { authorizationRequestDigest } from "../security/authorization.mjs";
import { executeRequest, loadConfiguration } from "../service/execution.mjs";
import {
  ensureLayout,
  loadInstance,
  readJsonl
} from "../service/state.mjs";
import { startService } from "../service/server.mjs";

const TEST_ISSUER = "ephemeral-ourselfd-test-issuer";
const TEST_SUBJECT = "bounded-test-subject";

async function withContext(run) {
  const parent = await mkdtemp(path.join(os.tmpdir(), "ourselfd-authority-test-"));
  const stateRoot = path.join(parent, "state");
  try {
    await ensureLayout(stateRoot);
    const instance = await loadInstance(stateRoot);
    const configuration = await loadConfiguration();
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const issuerRecord = {
      issuer: TEST_ISSUER,
      key_id: "test-key-v1",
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
      `${JSON.stringify({ schema_version: 1, issuers: [issuerRecord] }, null, 2)}\n`,
      { mode: 0o600 }
    );
    await run({
      parent,
      stateRoot,
      instance,
      configuration,
      privateKey,
      issuerRecord
    });
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
}

function createRequest(context, options = {}) {
  const now = options.now ?? new Date();
  const intent = {
    intent_id: options.intentId ?? randomUUID(),
    action: options.action ?? "CREATE_LOCAL_WITNESS",
    capability: options.capability ?? "CREATE_LOCAL_WITNESS",
    parameters: options.parameters ?? { witness_id: randomUUID() }
  };
  const nonce = options.authNonce ?? randomUUID();
  const authorizationInstanceId = options.authorizationInstanceId ??
    context.instance.instance_id;
  const authorization = {
    authorization_id: options.authorizationId ?? randomUUID(),
    instance_id: authorizationInstanceId,
    issuer: TEST_ISSUER,
    subject: TEST_SUBJECT,
    intent,
    action: options.authorizationAction ?? intent.action,
    capability: options.authorizationCapability ?? intent.capability,
    parameters_digest: options.parametersDigest ?? digestJson(intent.parameters),
    request_digest: "0".repeat(64),
    policy_version: options.policyVersion ?? context.configuration.policy.policy_version,
    policy_digest: options.policyDigest ?? context.configuration.policyDigest,
    issued_at: options.issuedAt ?? now.toISOString(),
    expires_at: options.expiresAt ??
      new Date(now.getTime() + 120_000).toISOString(),
    nonce,
    runtime_identity: {
      endpoint: "http://127.0.0.1/test-fixture",
      pid: options.runtimePid ?? process.pid,
      source_sha256: "795dbe44210f9036eb253f48d101edee96bfb52ccf914c65eb0099e22f959c98"
    },
    scope: {
      service: "ourselfd",
      environment: "local",
      instance_id: authorizationInstanceId,
      capability: intent.capability
    },
    signature: "pending",
    key_id: "test-key-v1"
  };
  const request = {
    schema_version: 1,
    request_id: options.requestId ?? randomUUID(),
    nonce: options.requestNonce ?? nonce,
    intent,
    authorization
  };
  authorization.request_digest = authorizationRequestDigest(request);
  authorization.signature = sign(
    null,
    canonicalJson(withoutSignature(authorization)),
    context.privateKey
  ).toString("base64url");
  return request;
}

async function invoke(service, route, body, token) {
  const response = await fetch(
    `http://127.0.0.1:${service.server.address().port}${route}`,
    {
      method: route === "/health" ? "GET" : "POST",
      headers: {
        ...(body ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(3000)
    }
  );
  return { status: response.status, body: await response.json() };
}

async function withService(context, run) {
  const signalListeners = {
    sigterm: process.listenerCount("SIGTERM"),
    sigint: process.listenerCount("SIGINT")
  };
  const service = await startService({ stateRoot: context.stateRoot });
  try {
    await run(service);
  } finally {
    await service.shutdown("TEST_CLEANUP");
    assert.equal(process.listenerCount("SIGTERM"), signalListeners.sigterm);
    assert.equal(process.listenerCount("SIGINT"), signalListeners.sigint);
  }
}

async function withServiceOptions(context, options, run) {
  const signalListeners = {
    sigterm: process.listenerCount("SIGTERM"),
    sigint: process.listenerCount("SIGINT")
  };
  const service = await startService({ ...options, stateRoot: context.stateRoot });
  try {
    await run(service);
  } finally {
    await service.shutdown("TEST_CLEANUP");
    assert.equal(process.listenerCount("SIGTERM"), signalListeners.sigterm);
    assert.equal(process.listenerCount("SIGINT"), signalListeners.sigint);
  }
}

async function expectServiceDenial(context, expectedCode, request) {
  const expectedStatus = [
    "NONCE_MISMATCH",
    "INSTANCE_MISMATCH",
    "REQUEST_BINDING_MISMATCH",
    "POLICY_DENIED",
    "CAPABILITY_MISMATCH",
    "PARAMETER_DIGEST_MISMATCH",
    "POLICY_VERSION_MISMATCH"
  ].includes(expectedCode) ? 403 : 401;
  await withService(context, async (service) => {
    const response = await invoke(service, "/v1/actions", request);
    assert.equal(response.status, expectedStatus, response.body.code);
    assert.equal(response.body.code, expectedCode);
    const witnesses = await readdir(path.join(context.stateRoot, "witnesses"));
    assert.deepEqual(witnesses, []);
  });
}

test("schemas and runtime agree on request nonce, intent id, and policy digest", async () => {
  const base = new URL("../schema/", import.meta.url);
  const requestSchema = JSON.parse(await readFile(new URL("action-request.v1.json", base), "utf8"));
  const envelopeSchema = JSON.parse(await readFile(new URL("authorization-envelope.v1.json", base), "utf8"));
  const issuerSchema = JSON.parse(await readFile(new URL("trusted-issuers.v1.json", base), "utf8"));
  const policySchema = JSON.parse(await readFile(new URL("policy.v1.json", base), "utf8"));
  const capabilitySchema = JSON.parse(await readFile(new URL("capability-registry.v1.json", base), "utf8"));
  assert.ok(requestSchema.required.includes("nonce"));
  assert.ok(requestSchema.properties.intent.required.includes("intent_id"));
  assert.ok(envelopeSchema.required.includes("policy_digest"));
  assert.ok(envelopeSchema.required.includes("request_digest"));
  assert.ok(issuerSchema.properties.issuers.items.required.includes("allowed_instances"));
  assert.ok(policySchema.required.includes("capabilities"));
  assert.ok(capabilitySchema.properties.capabilities.items.required.includes("rollback"));
});

test("accepts a signed scoped request, observes it, writes a bound receipt and local graph admission", async () => {
  await withContext(async (context) => {
    await withService(context, async (service) => {
      const health = await invoke(service, "/health");
      assert.equal(health.status, 200);
      assert.equal(health.body.result.service_status, "READY");
      const request = createRequest(context);
      const response = await invoke(service, "/v1/actions", request);
      assert.equal(response.status, 200, response.body.code);
      assert.equal(response.body.code, "LOCAL_GRAPH_ADMITTED");
      assert.equal(response.body.result.observer_identity_independent, false);
      assert.equal(response.body.result.institutional_selfgraph_admission, false);
      const recontact = await invoke(service, "/v1/recontact", {
        request_id: request.request_id
      });
      assert.equal(recontact.status, 200, recontact.body.code);
      assert.equal(recontact.body.result.classification, "VERIFIED_LOCAL_PERSISTED_STATE");
      assert.equal(recontact.body.result.identity_independence, "NOT_ESTABLISHED");
      const replay = await invoke(service, "/v1/actions", request);
      assert.equal(replay.status, 409);
      assert.equal(replay.body.code, "REPLAYED_AUTHORIZATION");
      const stopDenied = await invoke(service, "/v1/stop", null, "incorrect");
      assert.equal(stopDenied.status, 401);
      const stop = await invoke(service, "/v1/stop", null, service.controlToken);
      assert.equal(stop.status, 202);
    });
    const receiptFiles = await readdir(path.join(context.stateRoot, "receipts"));
    assert.equal(receiptFiles.length, 1);
    const receipt = JSON.parse(await readFile(
      path.join(context.stateRoot, "receipts", receiptFiles[0]),
      "utf8"
    ));
    assert.equal(receipt.observer_result.independent_identity, false);
    assert.equal(receipt.graph.institutional_selfgraph, false);
    assert.equal(receipt.authorization_digest.length, 64);
  });
});

test("persists request-time socket and process evidence bound to request, service, and boot", async () => {
  await withContext(async (context) => {
    let observedConnection;
    const request = createRequest(context, { runtimePid: 4242 });
    await withServiceOptions(context, {
      resolveClientProcess: async (connection) => {
        observedConnection = connection;
        return {
          status: "MATCHED",
          correlation: "UNIQUE_SOCKET_OWNER",
          client_pid: 4242,
          source: "test OS process observer",
          query_started_at: connection.received_at,
          query_completed_at: connection.received_at
        };
      }
    }, async (service) => {
      const response = await invoke(service, "/v1/actions", request);
      assert.equal(response.status, 200, response.body.code);
      assert.equal(observedConnection.protocol, "TCP");
      assert.equal(observedConnection.peer_endpoint.address, "127.0.0.1");
      assert.ok(observedConnection.peer_endpoint.port > 0);
      assert.equal(observedConnection.local_endpoint.port, service.server.address().port);
    });

    const audit = await readJsonl(context.stateRoot, "audit.jsonl");
    const traceEntry = audit.find((row) =>
      row.event === "REQUEST_CROSSING_PROCESS_TRACE" &&
      row.request_id === request.request_id
    );
    assert.ok(traceEntry);
    assert.equal(traceEntry.trace.request_id, request.request_id);
    assert.equal(traceEntry.trace.service.instance_id, context.instance.instance_id);
    assert.equal(traceEntry.trace.service.boot_id, traceEntry.boot_id);
    assert.equal(traceEntry.trace.service.pid, process.pid);
    assert.equal(traceEntry.trace.crossing.route, "POST /v1/actions");
    assert.equal(traceEntry.trace.crossing.peer_endpoint.port, observedConnection.peer_endpoint.port);
    assert.deepEqual(traceEntry.trace.process_observation, {
      status: "MATCHED",
      correlation: "UNIQUE_SOCKET_OWNER",
      client_pid: 4242,
      source: "test OS process observer",
      query_started_at: observedConnection.received_at,
      query_completed_at: observedConnection.received_at
    });
    const { audit_hash: auditHash, ...unsigned } = traceEntry;
    assert.equal(auditHash, digestJson(unsigned));
  });
});

test("rejects an invalid Ed25519 signature without creating an effect", async () => {
  await withContext(async (context) => {
    const request = createRequest(context);
    request.authorization.signature = Buffer.alloc(64).toString("base64url");
    await expectServiceDenial(context, "INVALID_SIGNATURE", request);
  });
});

test("rejects an expired signed authorization", async () => {
  await withContext(async (context) => {
    const now = new Date();
    const request = createRequest(context, {
      now,
      issuedAt: new Date(now.getTime() - 600_000).toISOString(),
      expiresAt: new Date(now.getTime() - 1_000).toISOString()
    });
    await expectServiceDenial(context, "EXPIRED_AUTHORIZATION", request);
  });
});

test("rejects a request nonce that differs from the signed authorization nonce", async () => {
  await withContext(async (context) => {
    const request = createRequest(context, { requestNonce: randomUUID() });
    await expectServiceDenial(context, "NONCE_MISMATCH", request);
  });
});

test("rejects a request id changed after the authorization was signed", async () => {
  await withContext(async (context) => {
    const request = createRequest(context);
    request.request_id = randomUUID();
    await expectServiceDenial(context, "REQUEST_BINDING_MISMATCH", request);
  });
});

test("rejects a signed authorization bound to a different policy digest", async () => {
  await withContext(async (context) => {
    const request = createRequest(context, { policyDigest: "0".repeat(64) });
    await expectServiceDenial(context, "POLICY_VERSION_MISMATCH", request);
  });
});

test("rejects an authorization scoped to another service instance", async () => {
  await withContext(async (context) => {
    const otherInstanceId = randomUUID();
    context.issuerRecord.allowed_instances.push(otherInstanceId);
    await writeFile(
      path.join(context.stateRoot, "trust", "issuers.json"),
      `${JSON.stringify({ schema_version: 1, issuers: [context.issuerRecord] }, null, 2)}\n`,
      { mode: 0o600 }
    );
    const request = createRequest(context, {
      authorizationInstanceId: otherInstanceId
    });
    await expectServiceDenial(context, "INSTANCE_MISMATCH", request);
  });
});

test("rejects a capability outside the policy allowlist", async () => {
  await withContext(async (context) => {
    const request = createRequest(context, {
      action: "UNLISTED_ACTION",
      capability: "UNLISTED_CAPABILITY"
    });
    await expectServiceDenial(context, "POLICY_DENIED", request);
  });
});

test("rejects a signed envelope whose action differs from the request intent", async () => {
  await withContext(async (context) => {
    const request = createRequest(context, { authorizationAction: "OTHER_ACTION" });
    await expectServiceDenial(context, "CAPABILITY_MISMATCH", request);
  });
});

test("rejects a signed request whose parameter digest does not match its parameters", async () => {
  await withContext(async (context) => {
    const request = createRequest(context, { parametersDigest: "0".repeat(64) });
    await expectServiceDenial(context, "PARAMETER_DIGEST_MISMATCH", request);
  });
});

test("rejects an authorization bound to a different policy digest", async () => {
  await withContext(async (context) => {
    const request = createRequest(context, { policyDigest: "0".repeat(64) });
    await expectServiceDenial(context, "POLICY_VERSION_MISMATCH", request);
  });
});

test("records actuator failure and preserves no success-shaped result", async () => {
  await withContext(async (context) => {
    const request = createRequest(context);
    const result = await executeRequest({
      stateRoot: context.stateRoot,
      instance: context.instance,
      request,
      configuration: context.configuration,
      bootId: randomUUID(),
      callerObservation: { status: "MATCHED", client_pid: request.authorization.runtime_identity.pid },
      dependencies: {
        runActuator: async () => ({
          exit_code: 1,
          signal: null,
          timed_out: false,
          output_overflow: false,
          stdout_digest: "0".repeat(64),
          stderr_digest: "1".repeat(64)
        })
      }
    });
    assert.deepEqual(result, { status: "FAILED", code: "ACTUATOR_FAILURE", result: null });
    const transitions = await readJsonl(context.stateRoot, "transition-ledger.jsonl");
    assert.equal(transitions.at(-1).status, "ACTUATOR_FAILURE");
    assert.equal((await readdir(path.join(context.stateRoot, "witnesses"))).length, 0);
  });
});

test("records observer disagreement after the actuator effect without admitting it", async () => {
  await withContext(async (context) => {
    const request = createRequest(context);
    const result = await executeRequest({
      stateRoot: context.stateRoot,
      instance: context.instance,
      request,
      configuration: context.configuration,
      bootId: randomUUID(),
      callerObservation: { status: "MATCHED", client_pid: request.authorization.runtime_identity.pid },
      dependencies: {
        runObserver: async () => ({
          exit_code: 0,
          signal: null,
          timed_out: false,
          output_overflow: false,
          stdout_digest: "0".repeat(64),
          stderr_digest: "1".repeat(64),
          result: {
            result: "OBSERVED",
            path: `witnesses/${request.intent.parameters.witness_id}.txt`,
            regular_file: true,
            byte_length: 32,
            sha256: "0".repeat(64),
            expected_match: false,
            mode: 0o600
          }
        })
      }
    });
    assert.equal(result.code, "OBSERVER_DISAGREEMENT");
    assert.equal((await readdir(path.join(context.stateRoot, "witnesses"))).length, 1);
    assert.equal((await readdir(path.join(context.stateRoot, "receipts"))).length, 0);
    assert.equal((await readdir(path.join(context.stateRoot, "graph", "admissions"))).length, 0);
  });
});

test("records missing receipt persistence and withholds graph admission", async () => {
  await withContext(async (context) => {
    const request = createRequest(context);
    const result = await executeRequest({
      stateRoot: context.stateRoot,
      instance: context.instance,
      request,
      configuration: context.configuration,
      bootId: randomUUID(),
      callerObservation: { status: "MATCHED", client_pid: request.authorization.runtime_identity.pid },
      dependencies: {
        persistReceipt: async () => {
          throw Object.assign(new Error("test receipt write failure"), { code: "TEST_RECEIPT_FAILURE" });
        }
      }
    });
    assert.equal(result.code, "RECEIPT_PERSISTENCE_FAILED");
    assert.equal((await readdir(path.join(context.stateRoot, "receipts"))).length, 0);
    assert.equal((await readdir(path.join(context.stateRoot, "graph", "admissions"))).length, 0);
  });
});

test("records local graph admission rejection after receipt persistence", async () => {
  await withContext(async (context) => {
    const request = createRequest(context);
    const result = await executeRequest({
      stateRoot: context.stateRoot,
      instance: context.instance,
      request,
      configuration: context.configuration,
      bootId: randomUUID(),
      callerObservation: { status: "MATCHED", client_pid: request.authorization.runtime_identity.pid },
      dependencies: {
        admitTransition: async () => {
          throw Object.assign(new Error("test graph rejection"), { code: "GRAPH_REJECTED" });
        }
      }
    });
    assert.equal(result.code, "GRAPH_ADMISSION_REJECTED");
    assert.equal((await readdir(path.join(context.stateRoot, "receipts"))).length, 1);
    assert.equal((await readdir(path.join(context.stateRoot, "graph", "admissions"))).length, 0);
  });
});

test("rejects a modified replay ledger rather than silently accepting replay state", async () => {
  await withContext(async (context) => {
    const request = createRequest(context);
    const first = await executeRequest({
      stateRoot: context.stateRoot,
      instance: context.instance,
      request,
      configuration: context.configuration,
      bootId: randomUUID(),
      callerObservation: { status: "MATCHED", client_pid: request.authorization.runtime_identity.pid }
    });
    assert.equal(first.status, "COMPLETED");
    const ledgerPath = path.join(context.stateRoot, "authorization-ledger.jsonl");
    await writeFile(ledgerPath, `${await readFile(ledgerPath, "utf8")}{}\n`, { mode: 0o600 });
    const replay = createRequest(context);
    await assert.rejects(
      executeRequest({
        stateRoot: context.stateRoot,
        instance: context.instance,
        request: replay,
        configuration: context.configuration,
        bootId: randomUUID(),
      callerObservation: { status: "MATCHED", client_pid: request.authorization.runtime_identity.pid }
      }),
      { code: "REPLAY_LEDGER_INVALID" }
    );
  });
});