#!/usr/bin/env node
import { spawn } from "node:child_process";
import { open, readFile, lstat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_STATE_ROOT,
  ensureLayout
} from "../service/state.mjs";

const BIN_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const SERVICE_SCRIPT = path.resolve(BIN_DIRECTORY, "../service/server.mjs");
const STATE_ROOT = path.resolve(process.env.OURSELFD_STATE_ROOT ?? DEFAULT_STATE_ROOT);

async function readRuntime() {
  const runtimePath = path.join(STATE_ROOT, "runtime.json");
  const stat = await lstat(runtimePath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.mode & 0o077) {
    throw new Error("RUNTIME_RECORD_UNSAFE");
  }
  return JSON.parse(await readFile(runtimePath, "utf8"));
}

async function requestService(runtime, route, token) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`http://${runtime.host}:${runtime.port}${route}`, {
    method: route === "/health" ? "GET" : "POST",
    headers,
    signal: AbortSignal.timeout(2000)
  });
  return { http_status: response.status, body: await response.json() };
}

async function waitForHealth(timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const runtime = await readRuntime();
      if (runtime.status === "READY") {
        const result = await requestService(runtime, "/health");
        if (
          result.http_status === 200 &&
          result.body.code === "SERVICE_READY" &&
          result.body.result?.service_status === "READY"
        ) {
          return { runtime, health: result.body };
        }
      }
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`SERVICE_START_TIMEOUT:${lastError?.message ?? "not responsive"}`);
}

async function start() {
  await ensureLayout(STATE_ROOT);
  try {
    const { runtime, health } = await waitForHealth(300);
    process.stdout.write(`${JSON.stringify({
      status: "ALREADY_RUNNING",
      instance_id: runtime.instance_id,
      pid: runtime.pid,
      host: runtime.host,
      port: runtime.port,
      health
    }, null, 2)}\n`);
    return;
  } catch (error) {
    let runtime;
    try {
      runtime = await readRuntime();
    } catch (readError) {
      if (readError.code !== "ENOENT") throw readError;
    }
    if (runtime?.status === "READY") {
      try {
        process.kill(runtime.pid, 0);
        throw new Error("SERVICE_RUNTIME_UNRESPONSIVE");
      } catch (probeError) {
        if (probeError.code !== "ESRCH") throw probeError;
      }
    }
    if (error.code && error.code !== "ENOENT") throw error;
  }

  const logPath = path.join(STATE_ROOT, "service.log");
  const logHandle = await open(logPath, "a", 0o600);
  const child = spawn(process.execPath, [SERVICE_SCRIPT], {
    detached: true,
    shell: false,
    stdio: ["ignore", logHandle.fd, logHandle.fd],
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      LANG: "C",
      OURSELFD_STATE_ROOT: STATE_ROOT
    }
  });
  child.once("error", (error) => {
    process.stderr.write(`${JSON.stringify({
      status: "FAILED",
      code: "SERVICE_SPAWN_FAILED",
      message: error.message
    })}\n`);
  });
  child.unref();
  await logHandle.close();
  const { runtime, health } = await waitForHealth();
  process.stdout.write(`${JSON.stringify({
    status: "STARTED",
    instance_id: runtime.instance_id,
    pid: runtime.pid,
    host: runtime.host,
    port: runtime.port,
    health
  }, null, 2)}\n`);
}

async function health() {
  const runtime = await readRuntime();
  const result = await requestService(runtime, "/health");
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.http_status !== 200 || result.body.code !== "SERVICE_READY") {
    process.exitCode = 1;
  }
}

async function stop() {
  const runtime = await readRuntime();
  if (runtime.status === "STOPPED") {
    process.stdout.write(`${JSON.stringify({
      status: "ALREADY_STOPPED",
      instance_id: runtime.instance_id
    })}\n`);
    return;
  }
  if (runtime.status !== "READY") throw new Error("SERVICE_NOT_READY_TO_STOP");
  const tokenPath = path.join(STATE_ROOT, "control.token");
  const tokenStat = await lstat(tokenPath);
  if (!tokenStat.isFile() || tokenStat.isSymbolicLink() || tokenStat.mode & 0o077) {
    throw new Error("CONTROL_TOKEN_UNSAFE");
  }
  const token = (await readFile(tokenPath, "utf8")).trim();
  const result = await requestService(runtime, "/v1/stop", token);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.http_status !== 202 || result.body.code !== "STOPPING") {
    throw new Error("SERVICE_STOP_REJECTED");
  }
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const next = await readRuntime();
    if (next.status === "STOPPED") {
      process.stdout.write(`${JSON.stringify({
        status: "STOPPED",
        instance_id: next.instance_id,
        stopped_at: next.stopped_at
      })}\n`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("SHUTDOWN_TIMEOUT");
}

async function main(args) {
  if (args.length !== 1 || !["start", "health", "stop"].includes(args[0])) {
    process.stderr.write("Usage: ourselfd <start|health|stop>\n");
    process.exitCode = 64;
    return;
  }
  if (args[0] === "start") await start();
  else if (args[0] === "health") await health();
  else await stop();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${JSON.stringify({
      status: "FAILED",
      code: error.code ?? error.message ?? "CLI_ERROR",
      message: error.message
    })}\n`);
    process.exitCode = 1;
  });
}