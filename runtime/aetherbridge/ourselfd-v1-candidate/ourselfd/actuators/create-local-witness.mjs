import { open, lstat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONTENT = "OURSELF LOCAL EXECUTION WITNESS\n";

export async function createLocalWitness(stateRoot, witnessId) {
  if (!UUID.test(witnessId ?? "")) throw new Error("ACTUATOR_INVALID_WITNESS_ID");
  const relativePath = `witnesses/${witnessId}.txt`;
  const absolutePath = path.join(stateRoot, relativePath);
  const parentStat = await lstat(path.dirname(absolutePath));
  if (!parentStat.isDirectory() || parentStat.isSymbolicLink()) {
    throw new Error("ACTUATOR_PARENT_NOT_REAL_DIRECTORY");
  }

  const handle = await open(absolutePath, "wx", 0o600);
  try {
    await handle.writeFile(CONTENT, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  process.stdout.write(`${JSON.stringify({ result: "CREATED", path: relativePath })}\n`);
}

const scriptPath = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  const [, , stateRoot, witnessId] = process.argv;
  if (!stateRoot || !witnessId || process.argv.length !== 4) {
    process.stderr.write("ACTUATOR_USAGE\n");
    process.exitCode = 64;
  } else {
    createLocalWitness(stateRoot, witnessId).catch((error) => {
      process.stderr.write(`${error.code ?? error.message}\n`);
      process.exitCode = 1;
    });
  }
}