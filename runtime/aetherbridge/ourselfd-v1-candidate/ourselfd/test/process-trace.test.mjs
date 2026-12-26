import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import {
  captureSocketSnapshot,
  parseLsofProcessOwners,
  resolveConnectionProcess
} from "../service/process-trace.mjs";

const snapshot = {
  received_at: "2026-10-07T08:01:00.000Z",
  protocol: "TCP",
  local_endpoint: { address: "127.0.0.1", port: 49172 },
  peer_endpoint: { address: "127.0.0.1", port: 52380 }
};
const clientSocket = "127.0.0.1:52380->127.0.0.1:49172";
const serverSocket = "127.0.0.1:49172->127.0.0.1:52380";

test("captures the accepted socket endpoints and crossing time", () => {
  const observedAt = "2026-10-07T08:01:00.000Z";
  assert.deepEqual(captureSocketSnapshot({
    localAddress: "::ffff:127.0.0.1",
    localPort: 49172,
    remoteAddress: "127.0.0.1",
    remotePort: 52380
  }, observedAt), snapshot);
});

test("parses machine-readable lsof process records", () => {
  assert.deepEqual(parseLsofProcessOwners(
    `p100\ncclient\nf12\nn${clientSocket}\np200\ncservice\nf14\nn${serverSocket}\n`
  ), [
    { pid: 100, names: [clientSocket] },
    { pid: 200, names: [serverSocket] }
  ]);
});

test("resolves only the process owning the exact outbound socket tuple", async () => {
  let queryArgs;
  const result = await resolveConnectionProcess(snapshot, {
    platform: "darwin",
    now: () => "2026-10-07T08:02:00.000Z",
    queryLsof: async (args) => {
      queryArgs = args;
      return `p100\ncclient\nf12\nn${clientSocket}\np200\ncservice\nf14\nn${serverSocket}\n`;
    }
  });
  assert.equal(result.status, "MATCHED");
  assert.equal(result.correlation, "UNIQUE_SOCKET_OWNER");
  assert.equal(result.client_pid, 100);
  assert.deepEqual(queryArgs, [
    "-nP",
    "-Fpcn",
    "-iTCP@127.0.0.1:52380",
    "-sTCP:ESTABLISHED"
  ]);
});

test("records a no-match result without inferring a process", async () => {
  const result = await resolveConnectionProcess(snapshot, {
    platform: "darwin",
    queryLsof: async () => `p200\ncservice\nf14\nn${serverSocket}\n`
  });
  assert.equal(result.status, "UNRESOLVED");
  assert.equal(result.correlation, "NO_MATCH");
  assert.equal(result.client_pid, null);
});

test("records ambiguous process ownership without selecting a PID", async () => {
  const result = await resolveConnectionProcess(snapshot, {
    platform: "darwin",
    queryLsof: async () =>
      `p100\ncclient-a\nf12\nn${clientSocket}\np101\ncclient-b\nf15\nn${clientSocket}\n`
  });
  assert.equal(result.status, "UNRESOLVED");
  assert.equal(result.correlation, "AMBIGUOUS_MATCH");
  assert.equal(result.client_pid, null);
});

test("records process observer failures explicitly", async () => {
  const result = await resolveConnectionProcess(snapshot, {
    platform: "darwin",
    queryLsof: async () => {
      throw Object.assign(new Error("lsof unavailable"), { code: "ENOENT" });
    }
  });
  assert.equal(result.status, "UNRESOLVED");
  assert.equal(result.correlation, "OBSERVATION_FAILED");
  assert.equal(result.client_pid, null);
  assert.equal(result.error_code, "ENOENT");
});

test("records unsupported platforms and invalid sockets as unresolved", async () => {
  const unsupported = await resolveConnectionProcess(snapshot, { platform: "linux" });
  assert.equal(unsupported.correlation, "UNSUPPORTED_PLATFORM");
  assert.equal(unsupported.client_pid, null);
  const invalid = await resolveConnectionProcess({
    ...snapshot,
    peer_endpoint: { address: "198.51.100.10", port: 1234 }
  }, { platform: "darwin" });
  assert.equal(invalid.correlation, "INVALID_SOCKET_TUPLE");
  assert.equal(invalid.client_pid, null);
});

test("observes the concrete client PID on an isolated macOS TCP crossing", {
  skip: process.platform !== "darwin",
  timeout: 5000
}, async () => {
  let finishObservation;
  let failObservation;
  const observation = new Promise((resolve, reject) => {
    finishObservation = resolve;
    failObservation = reject;
  });
  const server = createServer(async (request, response) => {
    try {
      finishObservation(await resolveConnectionProcess(captureSocketSnapshot(request.socket)));
      response.end("ok");
    } catch (error) {
      failObservation(error);
      response.statusCode = 500;
      response.end("failed");
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const client = spawn(process.execPath, [
    "-e",
    `fetch("http://127.0.0.1:${server.address().port}/").then((response) => response.text()).then((body) => { if (body !== "ok") process.exitCode = 1; }).catch((error) => { console.error(error); process.exitCode = 1; });`
  ], { stdio: "ignore" });
  try {
    const [result] = await Promise.all([observation, once(client, "close")]);
    assert.equal(result.status, "MATCHED");
    assert.equal(result.correlation, "UNIQUE_SOCKET_OWNER");
    assert.equal(result.client_pid, client.pid);
  } finally {
    if (client.exitCode === null) client.kill("SIGTERM");
    await new Promise((resolve) => server.close(resolve));
  }
});