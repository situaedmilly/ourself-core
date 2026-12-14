import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createCommunicationsAdmissionAdapter } from "../src/communications/crop-admission-adapter.mjs";

const makeEvent=(id,parents=[])=>({
  event_id:id,reality_id:"OURSELF",instance_id:"test-instance",parents,
  authority:{status:"ADMITTED",reference:"authority:"+id},
  execution:{status:"OBSERVED",receipt_id:"receipt:"+id,pre_state_hash:"pre:"+id,post_state_hash:"post:"+id},
  evidence:{status:"VERIFIED",digest:"sha256:"+id}
});
const makeIntent=()=>({
  intentId:randomUUID(),actorPrincipalId:randomUUID(),recipientPrincipalIds:[randomUUID()],
  action:"SEND_MESSAGE",requestedEffect:"LOCAL_ONLY"
});
const makeAuthority=intent=>({
  verified:true,decision:"ALLOW",intentId:intent.intentId,
  issuerPrincipalId:randomUUID(),authorityReceiptRef:"test-only:authority",
  scope:["SEND_MESSAGE","LOCAL_ONLY"],recipientPrincipalIds:intent.recipientPrincipalIds,
  issuedAt:new Date(Date.now()-1000),expiresAt:new Date(Date.now()+60000),
  nonce:randomUUID(),decisionDigest:"sha256:test",signatureRef:"test-only:signature",
  verification:{verified:true,signatureValid:true,issuerTrusted:true,revocationChecked:true,scopeMatched:true,nonceFresh:true}
});

test("binds independently supplied authority verification to a CROP proof",async()=>{
  const intent=makeIntent();
  const adapter=createCommunicationsAdmissionAdapter({
    authorityVerifier:{verify:async value=>makeAuthority(value)},
    causalEventFactory:async({intent})=>[
      makeEvent("principal:"+intent.intentId),
      makeEvent("membership:"+intent.intentId,["principal:"+intent.intentId])
    ]
  });
  const admission=await adapter(intent);
  assert.equal(admission.decision,"ALLOW");
  assert.equal(admission.intentId,intent.intentId);
  assert.equal(admission.cropProof.result,"ORDER_PROVEN");
  assert.equal(admission.cropProof.event_count,2);
  assert.equal(admission.cropProof.authority_and_evidence,"INPUT_ASSERTIONS_ONLY");
  assert.equal(admission.cropProofDigest.startsWith("sha256:"),true);
  assert.equal(admission.cropProofRef,"CROP:0.1:"+admission.cropProofDigest);
});

test("rejects authority that is not independently verified",async()=>{
  const intent=makeIntent();
  const adapter=createCommunicationsAdmissionAdapter({
    authorityVerifier:{verify:async()=>({verified:false})},
    causalEventFactory:async()=>[makeEvent("A")]
  });
  await assert.rejects(()=>adapter(intent),/AUTHORITY_UNVERIFIED/);
});

test("rejects missing causal dependencies through CROP",async()=>{
  const intent=makeIntent();
  const adapter=createCommunicationsAdmissionAdapter({
    authorityVerifier:{verify:async value=>makeAuthority(value)},
    causalEventFactory:async()=>[makeEvent("B",["missing-parent"])]
  });
  await assert.rejects(()=>adapter(intent),/MISSING_DEPENDENCY/);
});

test("rejects cyclic causal evidence through CROP",async()=>{
  const intent=makeIntent();
  const adapter=createCommunicationsAdmissionAdapter({
    authorityVerifier:{verify:async value=>makeAuthority(value)},
    causalEventFactory:async()=>[makeEvent("A",["B"]),makeEvent("B",["A"])]
  });
  await assert.rejects(()=>adapter(intent),/CAUSAL_CYCLE/);
});

test("requires an explicit authority verifier and causal event factory",()=>{
  assert.throws(()=>createCommunicationsAdmissionAdapter({causalEventFactory:async()=>[]}),/authorityVerifier.verify/);
  assert.throws(()=>createCommunicationsAdmissionAdapter({authorityVerifier:{verify(){} }}),/causalEventFactory/);
});
