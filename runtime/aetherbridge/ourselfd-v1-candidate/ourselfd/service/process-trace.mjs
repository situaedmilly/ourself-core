import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isIP } from "node:net";

const execFileAsync = promisify(execFile);
const LSOF_TIMEOUT_MS = 1000;
const LSOF_MAX_BUFFER = 16 * 1024;
const LSOF_SOURCE = "macOS lsof -nP -Fpcn";

function normalizeAddress(address) {
  return typeof address === "string" && address.startsWith("::ffff:")
    ? address.slice("::ffff:".length)
    : address;
}

function validLoopbackEndpoint(endpoint) {
  return (
    endpoint &&
    typeof endpoint.address === "string" &&
    isIP(endpoint.address) === 4 &&
    endpoint.address.startsWith("127.") &&
    Number.isInteger(endpoint.port) &&
    endpoint.port > 0 &&
    endpoint.port <= 65535
  );
}

export function captureSocketSnapshot(socket, receivedAt = new Date().toISOString()) {
  return {
    received_at: receivedAt,
    protocol: "TCP",
    local_endpoint: {
      address: normalizeAddress(socket?.localAddress ?? null),
      port: socket?.localPort ?? null
    },
    peer_endpoint: {
      address: normalizeAddress(socket?.remoteAddress ?? null),
      port: socket?.remotePort ?? null
    }
  };
}

export function parseLsofProcessOwners(output) {
  const processes = [];
  let current = null;
  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith("p")) {
      const pid = Number(line.slice(1));
      current = Number.isSafeInteger(pid) && pid > 0 ? { pid, names: [] } : null;
      if (current) processes.push(current);
    } else if (line.startsWith("n") && current) {
      current.names.push(line.slice(1));
    }
  }
  return processes;
}

async function runLsof(args) {
  const { stdout } = await execFileAsync("lsof", args, {
    encoding: "utf8",
    timeout: LSOF_TIMEOUT_MS,
    maxBuffer: LSOF_MAX_BUFFER,
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin:/usr/sbin:/sbin",
      LANG: "C"
    }
  });
  return stdout;
}

function unresolved(correlation, queryStartedAt, queryCompletedAt, errorCode = null) {
  return {
    status: "UNRESOLVED",
    correlation,
    client_pid: null,
    source: LSOF_SOURCE,
    query_started_at: queryStartedAt,
    query_completed_at: queryCompletedAt,
    ...(errorCode ? { error_code: errorCode } : {})
  };
}

export async function resolveConnectionProcess(
  snapshot,
  {
    platform = process.platform,
    queryLsof = runLsof,
    now = () => new Date().toISOString()
  } = {}
) {
  const queryStartedAt = now();
  if (platform !== "darwin") {
    return unresolved("UNSUPPORTED_PLATFORM", queryStartedAt, now());
  }

  const { local_endpoint: local, peer_endpoint: peer } = snapshot ?? {};
  if (!validLoopbackEndpoint(local) || !validLoopbackEndpoint(peer)) {
    return unresolved("INVALID_SOCKET_TUPLE", queryStartedAt, now());
  }

  const args = [
    "-nP",
    "-Fpcn",
    `-iTCP@${peer.address}:${peer.port}`,
    "-sTCP:ESTABLISHED"
  ];
  let output;
  try {
    output = await queryLsof(args);
  } catch (error) {
    return unresolved(
      "OBSERVATION_FAILED",
      queryStartedAt,
      now(),
      error.code ?? "PROCESS_OBSERVER_ERROR"
    );
  }

  const clientConnection = `${peer.address}:${peer.port}->${local.address}:${local.port}`;
  const matchingPids = new Set(
    parseLsofProcessOwners(output)
      .filter((entry) => entry.names.includes(clientConnection))
      .map((entry) => entry.pid)
  );
  const queryCompletedAt = now();
  if (matchingPids.size === 0) {
    return unresolved("NO_MATCH", queryStartedAt, queryCompletedAt);
  }
  if (matchingPids.size !== 1) {
    return unresolved("AMBIGUOUS_MATCH", queryStartedAt, queryCompletedAt);
  }
  return {
    status: "MATCHED",
    correlation: "UNIQUE_SOCKET_OWNER",
    client_pid: matchingPids.values().next().value,
    source: LSOF_SOURCE,
    query_started_at: queryStartedAt,
    query_completed_at: queryCompletedAt
  };
}