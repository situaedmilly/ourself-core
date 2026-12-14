import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { digest } from "../vendor/third-eye/third-eye-trust-revocation-plane.mjs";
import { R5_CONTRACT } from "../vendor/third-eye/third-eye-protected-verification.mjs";
import { createThirdEyeCommunicationsAuthorityVerifier } from "../src/communications/third-eye-authority-verifier.mjs";
import { createCommunicationsAdmissionAdapter } from "../src/communications/crop-admission-adapter.mjs";

const nowMs=Date.parse("2026-12-14T05:00:00.000Z");
const nowIso=new Date(nowMs).toISOString();
const intent=()=>({
  intentId:randomUUID(),actorPrincipalId:randomUUID(),recipientPrincipalIds:[randomUUID()],
  action:"SEND_MESSAGE",requestedEffect:"LOCAL_ONLY",payloadDigest:"sha256:test"
});
const event=(id,parents=[])=>({
  event_id:id,reality_id:"OURSELF",instance_id:"third-eye-communications-test",parents,
  authority:{status:"ADMITTED",reference:"test-only:"+id},
  execution:{status:"OBSERVED",receipt_id:"test-only:"+id,pre_state_hash:"pre:"+id,post_state_hash:"post:"+id},
  evidence:{status:"VERIFIED",digest:"sha256:"+id}
});

function fixture(overrides={}) {
  const snapshot={
    registryId:"osos-trust-test",sequence:8,policyVersion:"policy-communications-3",
    issuedAt:"2026-12-14T04:00:00.000Z",expiresAt:"2026-12-14T06:00:00.000Z",
    roots:[{rootId:"root-osos-test",fingerprint:"sha256:root",provenanceRef:"test-only:root-admission",admissionStatus:"ADMITTED",expiresAt:"2027-01-01T00:00:00.000Z"}],
    signature:"test-only:snapshot-signature"
  };
  const signedSnapshot={...snapshot}; delete signedSnapshot.signature;
  const snapshotDigest=digest(signedSnapshot);
  const journal={
    journalId:"revocations-communications-test",entries:[],
    headSequence:7,headHash:"revocation-head-test",
    policyVersion:"policy-communications-3",witnessReceipt:{id:"test-only:witness"}
  };
  const consumed=new Set();
  const dependencies={
    trustSnapshotProvider:async()=>snapshot,
    revocationJournalProvider:async()=>journal,
    verifySnapshot:async()=>({valid:true,issuerTrusted:true}),
    recontactRegistry:async()=>({status:"CURRENT",sequence:8,snapshotDigest}),
    readTrustMonotonicAnchor:async()=>({sequence:7,snapshotDigest:"prior-trust-digest"}),
    readRevocationMonotonicAnchor:async()=>({
      sequence:7,headHash:"revocation-head-test",
      revokedGrantIds:overrides.revokedGrantIds??[]
    }),
    recontactJournal:async()=>({
      status:"CURRENT",sequence:journal.headSequence,
      headHash:journal.headHash,policyVersion:journal.policyVersion
    }),
    verifyWitnessReceipt:async()=>({valid:true,independent:true}),
    verifiers:{
      "communications-r5":async({request,nonce})=>{
        const evidence={decision:"VERIFIED",requestId:request.requestId,grantId:request.grantId};
        const claims={...request}; delete claims.requestId;
        return {evidence,envelope:{
          contract:R5_CONTRACT,verifierId:"communications-r5",keyId:"r5-test-key",
          requestId:request.requestId,requestDigest:digest(request),nonce,
          issuedAt:nowMs,expiresAt:nowMs+20_000,
          evidenceDigest:digest(evidence),claims,signature:"test-only:signed-envelope"
        }};
      }
    },
    verifyAttestation:async({verifierId,envelope})=>({
      valid:overrides.signatureValid!==false,
      trusted:overrides.signatureTrusted!==false,
      verifierId,keyId:envelope.keyId
    }),
    consumeNonce:async({nonce})=>{
      if(consumed.has(nonce)) return false;
      consumed.add(nonce); return true;
    },
    resolveAuthorizationContext:async({intent,trustPlane})=>({
      verifierId:"communications-r5",
      principalId:intent.actorPrincipalId,
      grantId:"grant-communications-test",
      capabilityId:"capability-send-message",
      audience:"ourself-native-communications",
      realityId:"OURSELF",
      operation:"SEND_MESSAGE",
      scopes:["SEND_MESSAGE","LOCAL_ONLY"],
      policyVersion:trustPlane.policyVersion
    }),
    issueOsosAdmission:async({intent,request})=>{
      const admission={
        decision:"ALLOW",intentId:intent.intentId,
        issuerPrincipalId:"osos-test-issuer",
        authorityReceiptRef:"test-only:osos-admission:"+intent.intentId,
        scope:["SEND_MESSAGE","LOCAL_ONLY"],
        recipientPrincipalIds:intent.recipientPrincipalIds,
        issuedAt:new Date(nowMs-1000).toISOString(),
        expiresAt:new Date(nowMs+15_000).toISOString(),
        nonce:randomUUID(),decisionDigest:"sha256:test-only-osos-decision",
        signatureRef:"test-only:osos-signature",
        contextBinding:overrides.contextBinding??request,
        verification:{
          verified:true,signatureValid:true,issuerTrusted:true,
          revocationChecked:true,scopeMatched:true,nonceFresh:true
        }
      };
      return overrides.admissionOverride?overrides.admissionOverride(admission):admission;
    },
    clock:()=>nowMs
  };
  Object.assign(dependencies,overrides.dependencies??{});
  return dependencies;
}

test("composes R3 trust/revocation, R5 protected evidence, and OSOS admission before CROP",async()=>{
  const i=intent();
  const authorityVerifier=createThirdEyeCommunicationsAuthorityVerifier(fixture());
  const communicationsVerifier=createCommunicationsAdmissionAdapter({
    authorityVerifier,
    causalEventFactory:async({intent,authority})=>{
      const trust="trust:"+intent.intentId;
      const revocation="revocation:"+intent.intentId;
      const admission="admission:"+intent.intentId+":"+authority.thirdEyeEvidence.evidenceDigest;
      return [event(trust),event(revocation,[trust]),event(admission,[revocation])];
    }
  });
  const admission=await communicationsVerifier(i);
  assert.equal(admission.decision,"ALLOW");
  assert.equal(admission.verified,true);
  assert.equal(admission.cropProof.result,"ORDER_PROVEN");
  assert.equal(admission.cropProof.event_count,3);
  assert.equal(admission.thirdEyeEvidence.trustSequence,8);
  assert.equal(admission.thirdEyeEvidence.revocationSequence,7);
  assert.equal(admission.cropProof.authority_and_evidence,"INPUT_ASSERTIONS_ONLY");
});

test("untrusted R3 snapshot denies before OSOS admission issuance",async()=>{
  let issued=0;
  const deps=fixture({dependencies:{
    verifySnapshot:async()=>({valid:false,issuerTrusted:false}),
    issueOsosAdmission:async()=>{issued++;return {};}
  }});
  const verifier=createThirdEyeCommunicationsAuthorityVerifier(deps);
  const result=await verifier.verify(intent());
  assert.equal(result.verified,false);
  assert.equal(result.reason,"TRUST_SNAPSHOT_SIGNATURE_OR_ISSUER_UNTRUSTED");
  assert.equal(issued,0);
});

test("revoked grant denies before R5 and OSOS admission",async()=>{
  let issued=0;
  const deps=fixture({revokedGrantIds:["grant-communications-test"],dependencies:{
    issueOsosAdmission:async()=>{issued++;return {};}
  }});
  const result=await createThirdEyeCommunicationsAuthorityVerifier(deps).verify(intent());
  assert.equal(result.reason,"GRANT_REVOKED");
  assert.equal(issued,0);
});

test("invalid R5 signature provenance denies before OSOS admission",async()=>{
  let issued=0;
  const deps=fixture({signatureValid:false,dependencies:{
    issueOsosAdmission:async()=>{issued++;return {};}
  }});
  const result=await createThirdEyeCommunicationsAuthorityVerifier(deps).verify(intent());
  assert.equal(result.verified,false);
  assert.equal(result.reason,"VERIFIER_SIGNATURE_OR_PROVENANCE_UNTRUSTED");
  assert.equal(issued,0);
});

test("OSOS admission must bind the exact R5 request",async()=>{
  const deps=fixture({admissionOverride:admission=>({
    ...admission,contextBinding:{...admission.contextBinding,operation:"FOREIGN_SEND"}
  })});
  const result=await createThirdEyeCommunicationsAuthorityVerifier(deps).verify(intent());
  assert.equal(result.reason,"OSOS_ADMISSION_NOT_VALIDLY_BOUND");
});

test("requires an explicit OSOS admission issuer and trust dependencies",()=>{
  const deps=fixture();
  delete deps.issueOsosAdmission;
  assert.throws(()=>createThirdEyeCommunicationsAuthorityVerifier(deps),/issueOsosAdmission/);
  assert.throws(()=>createThirdEyeCommunicationsAuthorityVerifier({}),/THIRDEYE_DEPENDENCY_MISSING/);
});

test("rejects a foreign-effect intent at the local communications authority boundary",async()=>{
  const i={...intent(),requestedEffect:"FOREIGN_NETWORK"};
  const result=await createThirdEyeCommunicationsAuthorityVerifier(fixture()).verify(i);
  assert.equal(result.reason,"COMMUNICATIONS_INTENT_CONTEXT_INVALID");
});
