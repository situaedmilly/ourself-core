import { randomBytes, randomUUID } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import {
  lstat,
  mkdir,
  open,
  readFile,
  realpath,
  rename,
  unlink
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalJson } from "../protocol/canonical.mjs";

export const SERVICE_VERSION = "1.0.0";
export const DEFAULT_STATE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "state",
  "service-v1"
);

export async function ensurePrivateTree(root) {
  const requested = path.resolve(root);
  let absolute;
  try {
    const requestedStat = await lstat(requested);
    if (!requestedStat.isDirectory() || requestedStat.isSymbolicLink()) {
      throw new Error(`STATE_PATH_NOT_REAL_DIRECTORY:${requested}`);
    }
    absolute = await realpath(requested);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const missing = [];
    let existing = requested;
    while (true) {
      try {
        const stat = await lstat(existing);
        if (!stat.isDirectory()) {
          throw new Error(`STATE_PATH_NOT_REAL_DIRECTORY:${existing}`);
        }
        break;
      } catch (probeError) {
        if (probeError.code !== "ENOENT") throw probeError;
        missing.unshift(path.basename(existing));
        existing = path.dirname(existing);
      }
    }
    absolute = path.join(await realpath(existing), ...missing);
  }
  const parsed = path.parse(absolute);
  let current = parsed.root;
  for (const part of absolute.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try {
      await mkdir(current, { mode: 0o700 });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    const stat = await lstat(current);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error(`STATE_PATH_NOT_REAL_DIRECTORY:${current}`);
    }
    if (current === absolute && stat.mode & 0o077) {
      throw new Error("STATE_DIRECTORY_PERMISSIONS_TOO_BROAD");
    }
  }
  return absolute;
}

export async function ensureFile(filePath, initialValue) {
  try {
    const handle = await open(filePath, fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY, 0o600);
    try {
      const bytes = Buffer.isBuffer(initialValue)
        ? initialValue
        : typeof initialValue === "string"
          ? Buffer.from(initialValue)
          : Buffer.concat([canonicalJson(initialValue), Buffer.from("\n")]);
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    const stat = await lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new Error(`STATE_FILE_NOT_REGULAR:${path.basename(filePath)}`);
    }
    if (stat.mode & 0o077) {
      throw new Error(`STATE_FILE_PERMISSIONS_TOO_BROAD:${path.basename(filePath)}`);
    }
  }
}

export async function ensureLayout(stateRoot) {
  const absoluteRoot = await ensurePrivateTree(stateRoot);
  for (const relative of [
    "trust",
    "lifecycle",
    "authorizations",
    "intents",
    "observations",
    "receipts",
    "witnesses",
    "graph",
    "graph/admissions",
    "graph/recontacts"
  ]) {
    await ensurePrivateTree(path.join(absoluteRoot, relative));
  }
  await ensureFile(path.join(absoluteRoot, "trust", "issuers.json"), {
    schema_version: 1,
    issuers: []
  });
  for (const ledger of ["audit.jsonl", "authorization-ledger.jsonl", "transition-ledger.jsonl"]) {
    await ensureFile(path.join(absoluteRoot, ledger), "");
  }
  return absoluteRoot;
}

export async function loadInstance(stateRoot) {
  const filePath = path.join(stateRoot, "instance.json");
  try {
    const stat = await lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.mode & 0o077) {
      throw new Error("INSTANCE_RECORD_UNSAFE");
    }
    const instance = JSON.parse(await readFile(filePath, "utf8"));
    if (
      instance?.schema_version !== 1 ||
      instance.service !== "ourselfd" ||
      typeof instance.instance_id !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(instance.instance_id)
    ) {
      throw new Error("INSTANCE_RECORD_INVALID");
    }
    return instance;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const instance = {
    schema_version: 1,
    service: "ourselfd",
    instance_id: randomUUID(),
    created_at: new Date().toISOString(),
    classification: "LOCAL_SERVICE_INSTANCE"
  };
  try {
    const handle = await open(filePath, fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY, 0o600);
    try {
      await handle.writeFile(Buffer.concat([canonicalJson(instance), Buffer.from("\n")]));
      await handle.sync();
    } finally {
      await handle.close();
    }
    return instance;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    return loadInstance(stateRoot);
  }
}

export async function appendJsonl(stateRoot, relativePath, record) {
  const filePath = path.join(stateRoot, relativePath);
  const handle = await open(filePath, fsConstants.O_APPEND | fsConstants.O_WRONLY);
  try {
    await handle.writeFile(Buffer.concat([canonicalJson(record), Buffer.from("\n")]));
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export async function readJsonl(stateRoot, relativePath) {
  const raw = await readFile(path.join(stateRoot, relativePath), "utf8");
  return raw.split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

export async function writeExclusiveJson(stateRoot, relativePath, value) {
  const filePath = path.join(stateRoot, relativePath);
  const handle = await open(filePath, fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY, 0o600);
  const bytes = Buffer.concat([canonicalJson(value), Buffer.from("\n")]);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
  return { filePath, bytes };
}

export async function writeRuntimeControl(stateRoot, runtime, token) {
  await writeJsonAtomic(path.join(stateRoot, "runtime.json"), runtime, 0o600);
  const handle = await open(
    path.join(stateRoot, "control.token"),
    fsConstants.O_CREAT | fsConstants.O_TRUNC | fsConstants.O_WRONLY,
    0o600
  );
  try {
    await handle.writeFile(`${token}\n`);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export async function writeRuntimeStatus(stateRoot, runtime) {
  await writeJsonAtomic(path.join(stateRoot, "runtime.json"), runtime, 0o600);
}

export async function writeJsonAtomic(filePath, value, mode = 0o600) {
  const temporaryPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  const handle = await open(
    temporaryPath,
    fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY,
    mode
  );
  let failure;
  try {
    await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`);
    await handle.sync();
  } catch (error) {
    failure = error;
  }
  try {
    await handle.close();
  } catch (error) {
    failure = failure
      ? new AggregateError([failure, error], "RUNTIME_TEMP_FILE_CLOSE_FAILED")
      : error;
  }
  if (failure) {
    try {
      await unlink(temporaryPath);
    } catch (error) {
      if (error.code !== "ENOENT") {
        failure = new AggregateError([failure, error], "RUNTIME_TEMP_FILE_CLEANUP_FAILED");
      }
    }
    throw failure;
  }
  await rename(temporaryPath, filePath);
  const directory = await open(path.dirname(filePath), fsConstants.O_RDONLY);
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
}

export async function acquireServiceLock(stateRoot, pid, bootId) {
  const lockPath = path.join(stateRoot, "service.lock");
  let handle;
  try {
    handle = await open(
      lockPath,
      fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY,
      0o600
    );
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    const before = await lstat(lockPath);
    if (!before.isFile() || before.isSymbolicLink() || before.mode & 0o077) {
      throw new Error("SERVICE_LOCK_UNSAFE");
    }
    let existingBytes;
    try {
      existingBytes = await readFile(lockPath);
    } catch (readError) {
      throw new Error("SERVICE_LOCK_UNREADABLE", { cause: readError });
    }
    let existing;
    try {
      existing = JSON.parse(existingBytes.toString("utf8"));
    } catch (parseError) {
      throw new Error("SERVICE_LOCK_UNREADABLE", { cause: parseError });
    }
    if (
      !Number.isSafeInteger(existing?.pid) ||
      existing.pid <= 0 ||
      typeof existing.boot_id !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(existing.boot_id)
    ) {
      throw new Error("SERVICE_LOCK_INVALID");
    }
    let stale = false;
    try {
      process.kill(existing.pid, 0);
    } catch (probeError) {
      if (probeError.code === "ESRCH") stale = true;
      else if (probeError.code === "EPERM") {
        throw new Error("SERVICE_ALREADY_RUNNING", { cause: probeError });
      } else {
        throw probeError;
      }
    }
    if (!stale) throw new Error("SERVICE_ALREADY_RUNNING");
    const after = await lstat(lockPath);
    const afterBytes = await readFile(lockPath);
    if (
      !after.isFile() ||
      after.isSymbolicLink() ||
      after.dev !== before.dev ||
      after.ino !== before.ino ||
      !afterBytes.equals(existingBytes)
    ) {
      throw new Error("SERVICE_LOCK_CHANGED_DURING_RECOVERY");
    }
    await unlink(lockPath);
    try {
      handle = await open(
        lockPath,
        fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY,
        0o600
      );
    } catch (retryError) {
      if (retryError.code === "EEXIST") {
        throw new Error("SERVICE_ALREADY_RUNNING", { cause: retryError });
      }
      throw retryError;
    }
  }
  let failure;
  let ownedStat;
  try {
    ownedStat = await handle.stat();
    await handle.writeFile(`${JSON.stringify({ pid, boot_id: bootId })}\n`);
    await handle.sync();
  } catch (error) {
    failure = error;
  } finally {
    try {
      await handle.close();
    } catch (error) {
      failure = failure
        ? new AggregateError([failure, error], "SERVICE_LOCK_CLOSE_FAILED")
        : error;
    }
  }
  if (failure) {
    try {
      const current = await lstat(lockPath);
      if (
        ownedStat &&
        current.isFile() &&
        !current.isSymbolicLink() &&
        current.dev === ownedStat.dev &&
        current.ino === ownedStat.ino
      ) {
        await unlink(lockPath);
      }
    } catch (cleanupError) {
      if (cleanupError.code !== "ENOENT") {
        failure = new AggregateError([failure, cleanupError], "SERVICE_LOCK_CLEANUP_FAILED");
      }
    }
    throw failure;
  }
  return lockPath;
}

export async function releaseServiceLock(lockPath, bootId) {
  const stat = await lstat(lockPath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.mode & 0o077) {
    throw new Error("SERVICE_LOCK_UNSAFE");
  }
  const current = JSON.parse(await readFile(lockPath, "utf8"));
  if (current.boot_id !== bootId) throw new Error("SERVICE_LOCK_OWNERSHIP_MISMATCH");
  await unlink(lockPath);
}

export function createControlToken() {
  return randomBytes(32).toString("base64url");
}