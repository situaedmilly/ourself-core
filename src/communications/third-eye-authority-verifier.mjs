import { randomUUID } from "node:crypto";
import {
  verifyTrustRegistrySnapshot,
  evaluateRevocationJournal
} from "../../vendor/third-eye/third-eye-trust-revocation-plane.mjs";
import {
  createProtectedVerificationInterface
} from "../../vendor/third-eye/third-eye-protected-verification.mjs";

const nonempty=value=>typeof value==="string"&&value.trim().length>0;
const canonical=value=>{
  if(Array.isArray(value)) return "["+value.map(canonical).join(",")+"]";
  if(value&&typeof value==="object")
    return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonical(value[k])).join(",")+"}";
  return JSON.stringify(value);
};
const deny=reason=>({
  verified:false,
  decision:"DENY",
  reason,
  authority:"NOT_CREATED",
  admission:"NOT_CREATED",
  actuation:"NONE",
  effect:"NOT_ASSERTED"
});
const sameSet=(left,right)=>{
  if(!Array.isArray(left)||!Array.isArray(right)) return false;
  const a=[...left].sort(),b=[...right].sort();
  return a.length===b.length&&a.every((value,index)=>value===b[index]);
};

/**
 * Composes the pinned THIRDSERVEREYE R3 trust/revocation evaluator and R5
 * protected verifier with a separately injected OSOS admission issuer.
 *
 * R3 and R5 are candidate verification primitives. They do not create
 * institutional authority. issueOsosAdmission is therefore mandatory.
 */
export function createThirdEyeCommunicationsAuthorityVerifier({
  trustSnapshotProvider,
  revocationJournalProvider,
  verifySnapshot,
  recontactRegistry,
  readTrustMonotonicAnchor,
  readRevocationMonotonicAnchor,
  recontactJournal,
  verifyWitnessReceipt,
  verifiers,
  verifyAttestation,
  consumeNonce,
  resolveAuthorizationContext,
  issueOsosAdmission,
  clock=()=>Date.now()
}={}) {
  const requiredFunctions={
    trustSnapshotProvider,
    revocationJournalProvider,
    verifySnapshot,
    recontactRegistry,
    readTrustMonotonicAnchor,
    readRevocationMonotonicAnchor,
    recontactJournal,
    verifyWitnessReceipt,
    resolveAuthorizationContext,
    issueOsosAdmission,
    clock
  };
  for(const [name,value] of Object.entries(requiredFunctions)) {
    if(typeof value!=="function") throw new TypeError("THIRDEYE_DEPENDENCY_MISSING:"+name);
  }
  const protectedVerification=createProtectedVerificationInterface({
    verifiers,
    verifyAttestation,
    consumeNonce,
    clock
  });

  return Object.freeze({
    async verify(intent) {
      try {
        if(!intent||!nonempty(intent.intentId)||!nonempty(intent.actorPrincipalId)||
           intent.action!=="SEND_MESSAGE"||intent.requestedEffect!=="LOCAL_ONLY"||
           !Array.isArray(intent.recipientPrincipalIds)||intent.recipientPrincipalIds.length===0)
          return deny("COMMUNICATIONS_INTENT_CONTEXT_INVALID");

        const nowMs=clock();
        if(!Number.isSafeInteger(nowMs)) return deny("THIRDEYE_CLOCK_INVALID");
        const now=new Date(nowMs).toISOString();

        const [snapshot,journal]=await Promise.all([
          trustSnapshotProvider({intent,now}),
          revocationJournalProvider({intent,now})
        ]);
        const trustPlane=await verifyTrustRegistrySnapshot({
          snapshot,now,verifySnapshot,recontactRegistry,
          readMonotonicAnchor:readTrustMonotonicAnchor
        });
        if(trustPlane.status!=="CANDIDATE_TRUST_SNAPSHOT_VERIFIED")
          return deny(trustPlane.reason??"TRUST_SNAPSHOT_NOT_VERIFIED");

        const revocationState=await evaluateRevocationJournal({
          trustPlane,journal,now,
          readMonotonicAnchor:readRevocationMonotonicAnchor,
          recontactJournal,verifyWitnessReceipt
        });
        if(revocationState.status!=="CANDIDATE_REVOCATION_STATE_VERIFIED")
          return deny(revocationState.reason??"REVOCATION_STATE_NOT_VERIFIED");

        const context=await resolveAuthorizationContext({intent,trustPlane,revocationState,now});
        if(!context||!nonempty(context.verifierId)||context.principalId!==intent.actorPrincipalId||
           !nonempty(context.grantId)||!nonempty(context.capabilityId)||!nonempty(context.audience)||
           !nonempty(context.realityId)||context.operation!=="SEND_MESSAGE"||
           context.policyVersion!==trustPlane.policyVersion||
           !Array.isArray(context.scopes)||!context.scopes.includes("SEND_MESSAGE")||
           !context.scopes.includes("LOCAL_ONLY"))
          return deny("AUTHORIZATION_CONTEXT_INVALID");
        if(revocationState.revokedGrantIds.includes(context.grantId))
          return deny("GRANT_REVOKED");

        const request={
          requestId:intent.intentId,
          principalId:context.principalId,
          grantId:context.grantId,
          capabilityId:context.capabilityId,
          audience:context.audience,
          realityId:context.realityId,
          operation:context.operation,
          scopes:[...context.scopes],
          policyVersion:trustPlane.policyVersion,
          trustSequence:trustPlane.sequence,
          trustDigest:trustPlane.snapshotDigest,
          revocationSequence:revocationState.journalSequence,
          revocationHead:revocationState.journalHead
        };
        const nonce=randomUUID();
        const issued=await protectedVerification.invoke({
          verifierId:context.verifierId,
          request,
          nonce
        });
        if(issued.decision!=="VERIFICATION_TOKEN_ISSUED")
          return deny(issued.reason??"R5_VERIFICATION_DENIED");

        const evidence=protectedVerification.consume({
          token:issued.token,
          request,
          expectedVerifierId:context.verifierId,
          now:nowMs
        });
        if(evidence.decision!=="VERIFIED_EVIDENCE_CONSUMED")
          return deny(evidence.reason??"R5_EVIDENCE_CONSUMPTION_DENIED");

        const admission=await issueOsosAdmission({
          intent,
          request,
          trustPlane,
          revocationState,
          verifiedEvidence:evidence
        });
        const flags=["verified","signatureValid","issuerTrusted","revocationChecked","scopeMatched","nonceFresh"];
        if(!admission||admission.decision!=="ALLOW"||admission.intentId!==intent.intentId||
           !admission.contextBinding||canonical(admission.contextBinding)!==canonical(request)||
           flags.some(flag=>admission.verification?.[flag]!==true)||
           !sameSet(admission.recipientPrincipalIds,intent.recipientPrincipalIds)||
           !Array.isArray(admission.scope)||!admission.scope.includes("SEND_MESSAGE")||
           !admission.scope.includes("LOCAL_ONLY"))
          return deny("OSOS_ADMISSION_NOT_VALIDLY_BOUND");

        for(const field of ["issuerPrincipalId","authorityReceiptRef","nonce","decisionDigest","signatureRef"]) {
          if(!nonempty(admission[field])) return deny("OSOS_ADMISSION_EVIDENCE_MISSING:"+field);
        }
        const issuedAt=new Date(admission.issuedAt),expiresAt=new Date(admission.expiresAt);
        if(Number.isNaN(issuedAt.getTime())||Number.isNaN(expiresAt.getTime())||
           expiresAt<=new Date(nowMs)||expiresAt<=issuedAt)
          return deny("OSOS_ADMISSION_VALIDITY_INVALID");

        return {
          ...admission,
          verified:true,
          verification:admission.verification,
          thirdEyeEvidence:{
            trustRegistryId:trustPlane.registryId,
            trustSequence:trustPlane.sequence,
            trustDigest:trustPlane.snapshotDigest,
            revocationSequence:revocationState.journalSequence,
            revocationHead:revocationState.journalHead,
            verifierId:evidence.verifierId,
            evidenceDigest:evidence.evidenceDigest,
            keyId:evidence.keyId,
            requestId:intent.intentId
          }
        };
      } catch {
        return deny("THIRDEYE_AUTHORITY_VERIFICATION_DEPENDENCY_ERROR");
      }
    }
  });
}
