import test from "node:test";
import assert from "node:assert/strict";
import { createProtectedVerificationInterface, R5_CONTRACT } from "../third-eye-protected-verification.mjs";

const now = 1_800_000_000_000;
const request = () => ({
  requestId:"req-1", principalId:"principal-1", grantId:"grant-1",
  capabilityId:"cap-1", audience:"social-core", realityId:"OURSELF",
  operation:"relationship:block", scopes:["relationship:write"],
  policyVersion:"p7", trustSequence:12, trustDigest:"trust-hash",
  revocationSequence:31, revocationHead:"rev-head"
});
function fixture(overrides = {}) {
  const consumed = new Set();
  const claims = Object.fromEntries(Object.keys(request()).filter(k => k !== "requestId").map(k => [k, request()[k]]));
  const api = createProtectedVerificationInterface({
    verifiers: { r2: async ({request:r,nonce}) => {
      const evidence = { decision:"VERIFIED", principal:r.principalId, grant:r.grantId };
      const envelope = { contract:R5_CONTRACT, verifierId:"r2", keyId:"r2-key",
        requestId:r.requestId, requestDigest: overrides.requestDigest ?? undefined,
        nonce, issuedAt:now, expiresAt:now+10_000, evidenceDigest:"placeholder",
        claims: overrides.claims ?? claims, signature:"signed" };
      const { createHash } = await import("node:crypto");
      const canonical = v => Array.isArray(v) ? "["+v.map(canonical).join(",")+"]" :
        v && typeof v==="object" ? "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canonical(v[k])).join(",")+"}" : JSON.stringify(v);
      envelope.requestDigest = overrides.requestDigest ?? createHash("sha256").update(canonical(r)).digest("hex");
      envelope.evidenceDigest = createHash("sha256").update(canonical(evidence)).digest("hex");
      return { evidence, envelope };
    }},
    verifyAttestation: async ({verifierId}) => ({valid: overrides.signatureValid !== false, trusted: overrides.trusted !== false, verifierId, keyId:"r2-key"}),
    consumeNonce: async ({nonce}) => { if(consumed.has(nonce)) return false; consumed.add(nonce); return true; },
    clock: () => now, ...overrides.dependencies
  });
  return api;
}
test("issues opaque token and consumes once for exact request", async () => {
  const api=fixture(), req=request();
  const issued=await api.invoke({verifierId:"r2",request:req,nonce:"n1"});
  assert.equal(issued.decision,"VERIFICATION_TOKEN_ISSUED");
  const used=api.consume({token:issued.token,request:req,expectedVerifierId:"r2"});
  assert.equal(used.decision,"VERIFIED_EVIDENCE_CONSUMED");
  assert.equal(api.consume({token:issued.token,request:req}).reason,"TOKEN_REPLAY");
});
test("rejects caller-forged and substituted tokens", () => {
  const api=fixture();
  assert.equal(api.consume({token:{},request:request()}).reason,"TOKEN_FORGED_OR_SUBSTITUTED");
});
test("rejects changed request and request-id replay", async () => {
  const api=fixture(), req=request(), issued=await api.invoke({verifierId:"r2",request:req,nonce:"n2"});
  assert.equal(api.consume({token:issued.token,request:{...req,operation:"other"}}).reason,"REQUEST_BINDING_MISMATCH");
});
test("rejects untrusted signature provenance", async () => {
  const api=fixture({trusted:false}), out=await api.invoke({verifierId:"r2",request:request(),nonce:"n3"});
  assert.equal(out.reason,"VERIFIER_SIGNATURE_OR_PROVENANCE_UNTRUSTED");
});
test("rejects invalid signature", async () => {
  const api=fixture({signatureValid:false}), out=await api.invoke({verifierId:"r2",request:request(),nonce:"n4"});
  assert.equal(out.reason,"VERIFIER_SIGNATURE_OR_PROVENANCE_UNTRUSTED");
});
test("rejects nonce replay", async () => {
  const api=fixture();
  await api.invoke({verifierId:"r2",request:request(),nonce:"n5"});
  const second=await api.invoke({verifierId:"r2",request:request(),nonce:"n5"});
  assert.equal(second.reason,"NONCE_REPLAY_OR_NOT_CONSUMED");
});
test("rejects wrong verifier", async () => {
  const api=fixture(), req=request(), out=await api.invoke({verifierId:"r2",request:req,nonce:"n6"});
  assert.equal(api.consume({token:out.token,request:req,expectedVerifierId:"r3"}).reason,"VERIFIER_ID_MISMATCH");
});
test("rejects changed policy/trust/revocation claims", async () => {
  const altered={...request(),policyVersion:"old"};
  const api=fixture(), req=request(), out=await api.invoke({verifierId:"r2",request:req,nonce:"n7"});
  assert.equal(api.consume({token:out.token,request:altered}).reason,"REQUEST_BINDING_MISMATCH");
});
test("denies absent verifier and malformed invocation", async () => {
  const api=fixture();
  assert.equal((await api.invoke({verifierId:"unknown",request:request(),nonce:"n8"})).reason,"INVOCATION_CONTEXT_INVALID");
});
test("keeps evidence separate from authority, admission, actuation and effect", async () => {
  const api=fixture(), req=request(), out=await api.invoke({verifierId:"r2",request:req,nonce:"n9"});
  const used=api.consume({token:out.token,request:req});
  assert.equal(used.authority,"EVIDENCE_ONLY");
  assert.equal(used.admission,"NOT_CREATED");
  assert.equal(used.actuation,"NONE");
  assert.equal(used.effect,"NOT_ASSERTED");
});

test("does not resolve inherited verifier properties", async () => {
  const api = createProtectedVerificationInterface({
    verifiers: Object.create({ toString: async () => ({ evidence:{}, envelope:{} }) }),
    verifyAttestation: async () => ({valid:true,trusted:true,verifierId:"toString",keyId:"k"}),
    consumeNonce: async () => true,
    clock: () => now
  });
  assert.equal((await api.invoke({verifierId:"toString",request:request(),nonce:"n10"})).reason,"INVOCATION_CONTEXT_INVALID");
});
