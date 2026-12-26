import { digestJson, sha256 } from "../protocol/canonical.mjs";
import { writeExclusiveJson } from "../service/state.mjs";

export function createReceipt(fields) {
  const receipt = {
    receipt_version: "1.0.0",
    ...fields
  };
  const receipt_hash = digestJson(receipt);
  return { ...receipt, receipt_hash, hash_algorithm: "SHA-256" };
}

export function verifyReceipt(receipt) {
  if (
    !receipt ||
    receipt.hash_algorithm !== "SHA-256" ||
    typeof receipt.receipt_hash !== "string"
  ) return false;
  const { receipt_hash, hash_algorithm, ...fields } = receipt;
  return digestJson(fields) === receipt_hash;
}

export async function persistReceipt(stateRoot, receipt) {
  const relativePath = `receipts/${receipt.request_id}.json`;
  const result = await writeExclusiveJson(stateRoot, relativePath, receipt);
  return {
    path: relativePath,
    sha256: sha256(result.bytes),
    byte_length: result.bytes.byteLength
  };
}