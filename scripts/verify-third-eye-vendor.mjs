import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const pins=[
  ["vendor/third-eye/third-eye-trust-revocation-plane.mjs","cd8a6f13888c9a271d75bb075a3934a6a119b31b"],
  ["vendor/third-eye/test/third-eye-trust-revocation-plane.test.mjs","cc84796d4abf186e2af5d0578b78f126ee592951"],
  ["vendor/third-eye/contracts/THIRDSERVEREYE-TRUST-REVOCATION-PLANE-R3-v0.1.md","b115e47f5bc33ee98119287242701999fa747125"],
  ["vendor/third-eye/third-eye-protected-verification.mjs","6f22f4488726b339dd0d701fd7df40ef57e8f0b7"],
  ["vendor/third-eye/test/third-eye-protected-verification.test.mjs","c7270e30f8fe4a7301ff46bdc50d5b9b5f3da968"],
  ["vendor/third-eye/contracts/THIRDSERVEREYE-PROTECTED-VERIFICATION-R5-v0.1.md","e8c10a8f3a8109dc3220c8b27a9f8dba595aba3d"]
];
for(const [path,expected] of pins) {
  const content=await readFile(new URL("../"+path,import.meta.url));
  const header=Buffer.from("blob "+content.length+"\0");
  const actual=createHash("sha1").update(header).update(content).digest("hex");
  if(actual!==expected) throw new Error("VENDORED_SOURCE_DRIFT:"+path+":"+actual);
  process.stdout.write("PIN_OK "+path+" "+actual+"\n");
}
process.stdout.write("THIRDEYE_VENDOR_PROVENANCE=PASS\n");
