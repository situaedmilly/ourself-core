import { createServer } from "node:http";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { lstat, open, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { digestJson } from "../protocol/canonical.mjs";
import { parseStrictJsonBytes } from "../../../capability-registry-v0.1/src/strict-jcs.mjs";
import { ServiceError } from "../security/errors.mjs";
import {
  captureSocketSnapshot,
  resolveConnectionProcess
} from "./process-trace.mjs";
import { validateRequest } from "../security/authorization.mjs";
import {
  acquireServiceLock,
  createControlToken,
  DEFAULT_STATE_ROOT,
  ensureLayout,
  loadInstance,
  releaseServiceLock,
  writeExclusiveJson,
  writeRuntimeStatus
} from "./state.mjs";
import {
  appendAudit,
  executeRequest,
  loadConfiguration,
  recontactTransition
} from "./execution.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MODULE_PATH = fileURLToPath(import.meta.url);

function send(response, status, body) {
  if (response.headersSent || response.destroyed) return;
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  response.end(`${JSON.stringify(body)}\n`);
}

function logFailure(event, error) {
  process.stderr.write(`${JSON.stringify({
    event,
    code: error.code ?? error.message ?? "INTERNAL_ERROR",
    message: error.message
  })}\n`);
}

async function readRequestBody(request, maxBytes) {
  if (!request.headers["content-type"]?.toLowerCase().startsWith("application/json")) {
    throw new ServiceError("UNSUPPORTED_MEDIA_TYPE", 415);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new ServiceError("REQUEST_TOO_LARGE", 413);
    chunks.push(chunk);
  }
  try {
    return parseStrictJsonBytes(Buffer.concat(chunks), { maxBytes }).value;
  } catch (error) {
    throw new ServiceError(error.code ?? "INVALID_JSON", 400, error.message);
  }
}

function responseEnvelope(instanceId, requestId, status, code, result = null) {
  return {
    schema_version: 1,
    request_id: requestId,
    instance_id: instanceId,
    status,
    code,
    result
  };
}

function bearerMatches(request, token) {
  const header = request.headers.authorization ?? "";
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;
  const candidate = Buffer.from(header.slice(prefix.length));
  const expected = Buffer.from(token);
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

async function writeLifecycleReceipt(stateRoot, kind, fields) {
  const unsigned = {
    schema_version: 1,
    receipt_id: randomUUID(),
    receipt_type: kind,
    ...fields
  };
  const receipt = { ...unsigned, receipt_hash: digestJson(unsigned) };
  const relativePath = `lifecycle/${receipt.receipt_id}.json`;
  await writeExclusiveJson(stateRoot, relativePath, receipt);
  return { ...receipt, path: relativePath };
}

async function writeControlToken(stateRoot, token) {
  const handle = await open(
    path.join(stateRoot, "control.token"),
    "wx",
    0o600
  );
  try {
    await handle.writeFile(`${token}\n`);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

function logResponseFailure(error) {
  logFailure("SERVICE_REQUEST_FAILURE", error);
}

export async function startService({
  stateRoot = path.resolve(process.env.OURSELFD_STATE_ROOT ?? DEFAULT_STATE_ROOT),
  host = "127.0.0.1",
  port = 0,
  resolveClientProcess = resolveConnectionProcess
} = {}) {
  if (host !== "127.0.0.1" || !Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("LISTEN_SCOPE_INVALID");
  }
  stateRoot = await ensureLayout(stateRoot);
  const [instance, configuration] = await Promise.all([
    loadInstance(stateRoot),
    loadConfiguration()
  ]);
  const bootId = randomUUID();
  const lockPath = await acquireServiceLock(stateRoot, process.pid, bootId);
  const tokenPath = path.join(stateRoot, "control.token");
  try {
    const existingToken = await lstat(tokenPath);
    if (!existingToken.isFile() || existingToken.isSymbolicLink() || existingToken.mode & 0o077) {
      throw new Error("CONTROL_TOKEN_UNSAFE");
    }
    await unlink(tokenPath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      await releaseServiceLock(lockPath, bootId);
      throw error;
    }
  }
  const controlToken = createControlToken();
  const startedAt = new Date().toISOString();
  let lifecycleStatus = "STARTING";
  let shutdownPromise;
  let handleSigterm;
  let handleSigint;
  let queue = Promise.resolve();
  const server = createServer(async (request, response) => {
    let requestId = null;
    let url;
    const recordDenial = async (event, error, requestedId) => {
      try {
        await appendAudit(stateRoot, {
          event,
          request_id: requestedId ?? null,
          method: request.method ?? null,
          path: url?.pathname ?? null,
          query: url?.search ?? null,
          boot_id: bootId,
          service_pid: process.pid,
          code: error.code ?? "INTERNAL_ERROR",
          recorded_at: new Date().toISOString()
        });
      } catch (auditError) {
        logFailure("AUDIT_WRITE_FAILED", auditError);
        send(response, 500, responseEnvelope(
          instance.instance_id,
          requestedId ?? null,
          "FAILED",
          "AUDIT_WRITE_FAILED"
        ));
        return;
      }
      const status = error instanceof ServiceError ? error.status : 500;
      send(response, status, responseEnvelope(
        instance.instance_id,
        requestedId ?? null,
        status < 500 ? "DENIED" : "FAILED",
        error.code ?? "INTERNAL_ERROR"
      ));
    };

    try {
      url = new URL(request.url, `http://${host}`);
    } catch (error) {
      await recordDenial("REQUEST_REJECTED", new ServiceError("INVALID_URL", 400, error.message), null);
      return;
    }

    if (request.method === "GET" && url.pathname === "/health") {
      const status = lifecycleStatus === "READY" ? 200 : 503;
      send(response, status, responseEnvelope(
        instance.instance_id,
        null,
        lifecycleStatus === "READY" ? "COMPLETED" : "FAILED",
        lifecycleStatus === "READY" ? "SERVICE_READY" : "SERVICE_NOT_READY",
        {
          service_status: lifecycleStatus,
          service_version: "1.0.0",
          pid: process.pid,
          boot_id: bootId,
          started_at: startedAt,
          host,
          port: server.address()?.port ?? null,
          capabilities: configuration.capabilities.map((entry) => entry.capability_id),
          issuer_registry_default_deny: true,
          graph_boundary: "LOCAL_FILE_ADAPTER_ONLY"
        }
      ));
      return;
    }

    try {
      if (request.method === "POST" && url.pathname === "/v1/actions") {
        const connection = captureSocketSnapshot(request.socket);
        const processObservation = Promise.resolve()
          .then(() => resolveClientProcess(connection))
          .catch((error) => ({
            status: "UNRESOLVED",
            correlation: "OBSERVATION_FAILED",
            client_pid: null,
            source: "process resolver",
            query_started_at: connection.received_at,
            query_completed_at: new Date().toISOString(),
            error_code: error.code ?? "PROCESS_OBSERVER_ERROR"
          }));
        let body;
        let bodyError;
        try {
          body = await readRequestBody(request, configuration.policy.max_request_bytes);
        } catch (error) {
          bodyError = error;
        }
        requestId = typeof body?.request_id === "string" && UUID.test(body.request_id)
          ? body.request_id
          : null;
        const trace = {
          schema_version: 1,
          trace_id: randomUUID(),
          request_id: requestId,
          service: {
            instance_id: instance.instance_id,
            boot_id: bootId,
            pid: process.pid
          },
          crossing: {
            route: "POST /v1/actions",
            received_at: connection.received_at,
            protocol: connection.protocol,
            local_endpoint: connection.local_endpoint,
            peer_endpoint: connection.peer_endpoint
          },
          process_observation: await processObservation
        };
        try {
          await appendAudit(stateRoot, {
            event: "REQUEST_CROSSING_PROCESS_TRACE",
            request_id: requestId,
            boot_id: bootId,
            trace
          });
        } catch (error) {
          logFailure("REQUEST_TRACE_PERSISTENCE_FAILED", error);
          send(response, 500, responseEnvelope(
            instance.instance_id,
            requestId,
            "FAILED",
            "REQUEST_TRACE_PERSISTENCE_FAILED"
          ));
          return;
        }
        if (bodyError) throw bodyError;
        const operation = queue.then(async () => {
          try {
            validateRequest(body);
            const result = await executeRequest({
              stateRoot,
              instance,
              request: body,
              configuration,
              bootId,
              callerObservation: trace.process_observation
            });
            if (result.status === "COMPLETED") {
              await appendAudit(stateRoot, {
                event: "REQUEST_COMPLETED",
                request_id: body.request_id,
                authorization_id: result.result.authorization_id,
                recorded_at: new Date().toISOString()
              });
              send(response, 200, responseEnvelope(
                instance.instance_id,
                body.request_id,
                "COMPLETED",
                result.code,
                result.result
              ));
            } else {
              await appendAudit(stateRoot, {
                event: "REQUEST_FAILED",
                request_id: body.request_id,
                code: result.code,
                recorded_at: new Date().toISOString()
              });
              send(response, 409, responseEnvelope(
                instance.instance_id,
                body.request_id,
                "FAILED",
                result.code,
                result.result
              ));
            }
          } catch (error) {
            logResponseFailure(error);
            await recordDenial("REQUEST_DENIED", error, body?.request_id);
          }
        });
        queue = operation.then(() => undefined);
        await operation;
        return;
      }

      if (request.method === "POST" && url.pathname === "/v1/recontact") {
        const body = await readRequestBody(request, 4096);
        if (
          !body ||
          Object.keys(body).length !== 1 ||
          !Object.hasOwn(body, "request_id") ||
          !UUID.test(body.request_id ?? "")
        ) {
          throw new ServiceError("INVALID_RECONTACT_REQUEST", 400);
        }
        const result = await recontactTransition({
          stateRoot,
          requestId: body.request_id,
          recontactProcess: { pid: process.pid, boot_id: bootId, boundary: "SERVICE_PROCESS" }
        });
        send(response, 200, responseEnvelope(
          instance.instance_id,
          body.request_id,
          "COMPLETED",
          "LOCAL_STATE_RECONTACTED",
          result
        ));
        return;
      }

      if (request.method === "POST" && url.pathname === "/v1/stop") {
        if (!bearerMatches(request, controlToken)) {
          throw new ServiceError("CONTROL_AUTHORIZATION_REQUIRED", 401);
        }
        send(response, 202, responseEnvelope(
          instance.instance_id,
          null,
          "COMPLETED",
          "STOPPING",
          { boot_id: bootId }
        ));
        setImmediate(() => {
          void shutdown("CONTROL_API").catch((error) => logFailure("SHUTDOWN_FAILED", error));
        });
        return;
      }

      throw new ServiceError("ROUTE_NOT_FOUND", 404);
    } catch (error) {
      logResponseFailure(error);
      await recordDenial("REQUEST_REJECTED", error, requestId);
    }
  });

  server.requestTimeout = 10000;
  server.headersTimeout = 5000;
  server.maxHeadersCount = 64;
  const shutdown = async (reason) => {
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = (async () => {
      process.removeListener("SIGTERM", handleSigterm);
      process.removeListener("SIGINT", handleSigint);
      lifecycleStatus = "STOPPING";
      await writeRuntimeStatus(stateRoot, {
        schema_version: 1,
        status: lifecycleStatus,
        service_version: "1.0.0",
        instance_id: instance.instance_id,
        boot_id: bootId,
        pid: process.pid,
        host,
        port: server.address()?.port ?? port,
        started_at: startedAt,
        stopping_at: new Date().toISOString()
      });
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
      const stoppedAt = new Date().toISOString();
      const shutdownReceipt = await writeLifecycleReceipt(stateRoot, "SERVICE_SHUTDOWN", {
        instance_id: instance.instance_id,
        boot_id: bootId,
        pid: process.pid,
        reason,
        stopped_at: stoppedAt
      });
      await appendAudit(stateRoot, {
        event: "SERVICE_SHUTDOWN",
        boot_id: bootId,
        receipt_hash: shutdownReceipt.receipt_hash,
        recorded_at: stoppedAt
      });
      lifecycleStatus = "STOPPED";
      await writeRuntimeStatus(stateRoot, {
        schema_version: 1,
        status: lifecycleStatus,
        service_version: "1.0.0",
        instance_id: instance.instance_id,
        boot_id: bootId,
        pid: process.pid,
        host,
        port: server.address()?.port ?? port,
        started_at: startedAt,
        stopped_at: stoppedAt
      });
      await unlink(path.join(stateRoot, "control.token")).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
      await releaseServiceLock(lockPath, bootId);
    })();
    return shutdownPromise;
  };

  handleSigterm = () => {
    void shutdown("SIGTERM").catch((error) => logFailure("SHUTDOWN_FAILED", error));
  };
  handleSigint = () => {
    void shutdown("SIGINT").catch((error) => logFailure("SHUTDOWN_FAILED", error));
  };

  server.on("error", (error) => {
    lifecycleStatus = "DEGRADED";
    logFailure("SERVICE_ERROR", error);
  });
  try {
    await writeRuntimeStatus(stateRoot, {
      schema_version: 1,
      status: lifecycleStatus,
      service_version: "1.0.0",
      instance_id: instance.instance_id,
      boot_id: bootId,
      pid: process.pid,
      host,
      started_at: startedAt
    });
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        server.removeListener("error", reject);
        resolve();
      });
    });
    lifecycleStatus = "READY";
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("LISTEN_ADDRESS_INVALID");
    await writeControlToken(stateRoot, controlToken);
    await writeRuntimeStatus(stateRoot, {
      schema_version: 1,
      status: lifecycleStatus,
      service_version: "1.0.0",
      instance_id: instance.instance_id,
      boot_id: bootId,
      pid: process.pid,
      host,
      port: address.port,
      started_at: startedAt
    });
    const startupReceipt = await writeLifecycleReceipt(stateRoot, "SERVICE_STARTUP", {
      instance_id: instance.instance_id,
      boot_id: bootId,
      pid: process.pid,
      host,
      port: address.port,
      started_at: startedAt,
      policy_version: configuration.policy.policy_version,
      policy_digest: configuration.policyDigest
    });
    await appendAudit(stateRoot, {
      event: "SERVICE_STARTUP",
      boot_id: bootId,
      receipt_hash: startupReceipt.receipt_hash,
      recorded_at: startedAt
    });
  } catch (error) {
    lifecycleStatus = "DEGRADED";
    await new Promise((resolve) => server.close(() => resolve()));
    try {
      const tokenPath = path.join(stateRoot, "control.token");
      const tokenStat = await lstat(tokenPath);
      if (!tokenStat.isFile() || tokenStat.isSymbolicLink()) {
        throw new Error("CONTROL_TOKEN_UNSAFE");
      }
      await unlink(tokenPath);
    } catch (cleanupError) {
      if (cleanupError.code !== "ENOENT") {
        throw new AggregateError([error, cleanupError], "SERVICE_START_CLEANUP_FAILED");
      }
    }
    try {
      await writeRuntimeStatus(stateRoot, {
        schema_version: 1,
        status: lifecycleStatus,
        service_version: "1.0.0",
        instance_id: instance.instance_id,
        boot_id: bootId,
        pid: process.pid,
        host,
        degraded_at: new Date().toISOString(),
        failure: error.message
      });
      await releaseServiceLock(lockPath, bootId);
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "SERVICE_START_CLEANUP_FAILED");
    }
    throw error;
  }

  process.stdout.write(`${JSON.stringify({
    event: "SERVICE_STARTED",
    status: lifecycleStatus,
    instance_id: instance.instance_id,
    boot_id: bootId,
    pid: process.pid,
    host,
    port: server.address().port
  })}\n`);
  process.once("SIGTERM", handleSigterm);
  process.once("SIGINT", handleSigint);
  return { server, instance, bootId, stateRoot, shutdown, controlToken };
}

if (process.argv[1] && path.resolve(process.argv[1]) === MODULE_PATH) {
  startService().catch((error) => {
    process.stderr.write(`${JSON.stringify({
      event: "SERVICE_START_FAILED",
      code: error.code ?? error.message ?? "START_FAILED",
      message: error.message
    })}\n`);
    process.exitCode = 1;
  });
}