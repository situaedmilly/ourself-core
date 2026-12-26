import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EXPECTED = Buffer.from("OURSELF LOCAL EXECUTION WITNESS\n", "utf8");

export async function observeWitness(stateRoot, witnessId) {
  if (!UUID.test(witnessId ?? "")) throw new Error("OBSERVER_INVALID_WITNESS_ID");
  const relativePath = `witnesses/${witnessId}.txt`;
  const absolutePath = path.join(stateRoot, relativePath);
  const stat = await lstat(absolutePath);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error("OBSERVER_TARGET_NOT_REGULAR_FILE");
  }
  const bytes = await readFile(absolutePath);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  process.stdout.write(`${JSON.stringify({
    result: "OBSERVED",
    path: relativePath,
    regular_file: true,
    byte_length: bytes.byteLength,
    sha256,
    expected_match: bytes.equals(EXPECTED),
    mode: stat.mode & 0o777
  })}\n`);
}

const scriptPath = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  const [, , stateRoot, witnessId] = process.argv;
  if (!stateRoot || !witnessId || process.argv.length !== 4) {
    process.stderr.write("OBSERVER_USAGE\n");
    process.exitCode = 64;
  } else {
    observeWitness(stateRoot, witnessId).catch((error) => {
      process.stderr.write(`${error.code ?? error.message}\n`);
      process.exitCode = 1;
    });
  }
}