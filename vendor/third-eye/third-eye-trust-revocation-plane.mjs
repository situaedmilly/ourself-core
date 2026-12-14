import { createHash } from "node:crypto";
const iso=v=>typeof v==="string"&&Number.isFinite(Date.parse(v));
const ne=v=>typeof v==="string"&&v.trim().length>0;
export function canonicalize(v){if(Array.isArray(v))return "["+v.map(canonicalize).join(",")+"]";if(v&&typeof v==="object")return "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canonicalize(v[k])).join(",")+"}";return JSON.stringify(v);}
export function digest(v){return createHash("sha256").update(canonicalize(v)).digest("hex");}
const deny=reason=>Object.freeze({status:"DENY",reason,trust:"UNVERIFIED",revocation:"UNKNOWN",authority:"NOT_CREATED",admission:"NOT_CREATED",actuation:"NONE",effect:"NOT_ASSERTED"});
export async function verifyTrustRegistrySnapshot({snapshot,now,verifySnapshot,recontactRegistry,readMonotonicAnchor}={}){
if(!iso(now)||!snapshot||!Array.isArray(snapshot.roots)||!ne(snapshot.registryId)||!Number.isSafeInteger(snapshot.sequence)||snapshot.sequence<1||!ne(snapshot.policyVersion)||!iso(snapshot.issuedAt)||!iso(snapshot.expiresAt)||Date.parse(snapshot.issuedAt)>Date.parse(now)||Date.parse(snapshot.expiresAt)<=Date.parse(now))return deny("TRUST_SNAPSHOT_INVALID_OR_EXPIRED");
if(typeof verifySnapshot!=="function"||typeof recontactRegistry!=="function"||typeof readMonotonicAnchor!=="function")return deny("TRUST_PLANE_DEPENDENCY_MISSING");
const signed={...snapshot};delete signed.signature;const snapshotDigest=digest(signed);let sig,remote,anchor;
try{sig=await verifySnapshot({snapshotDigest,signature:snapshot.signature,registryId:snapshot.registryId});remote=await recontactRegistry({registryId:snapshot.registryId});anchor=await readMonotonicAnchor({registryId:snapshot.registryId});}catch{return deny("TRUST_PLANE_DEPENDENCY_ERROR");}
if(sig?.valid!==true||sig?.issuerTrusted!==true)return deny("TRUST_SNAPSHOT_SIGNATURE_OR_ISSUER_UNTRUSTED");
if(remote?.status!=="CURRENT"||remote.sequence!==snapshot.sequence||remote.snapshotDigest!==snapshotDigest)return deny("TRUST_REGISTRY_RECONTACT_MISMATCH");
if(!Number.isSafeInteger(anchor?.sequence)||anchor.sequence>snapshot.sequence||(anchor.sequence===snapshot.sequence&&anchor.snapshotDigest!==snapshotDigest))return deny("TRUST_SNAPSHOT_ROLLBACK_OR_ANCHOR_MISMATCH");
if(snapshot.roots.some(r=>!ne(r.rootId)||!ne(r.fingerprint)||!ne(r.provenanceRef)||r.admissionStatus!=="ADMITTED"||!iso(r.expiresAt)||Date.parse(r.expiresAt)<=Date.parse(now)))return deny("TRUST_ROOT_PROVENANCE_OR_ADMISSION_INVALID");
return Object.freeze({status:"CANDIDATE_TRUST_SNAPSHOT_VERIFIED",registryId:snapshot.registryId,sequence:snapshot.sequence,snapshotDigest,policyVersion:snapshot.policyVersion,rootIds:Object.freeze(snapshot.roots.map(r=>r.rootId)),trust:"VERIFIED_BY_INJECTED_TRUST_PLANE",authority:"NOT_CREATED",admission:"NOT_CREATED",actuation:"NONE",effect:"NOT_ASSERTED"});
}
export async function evaluateRevocationJournal({trustPlane,journal,now,readMonotonicAnchor,recontactJournal,verifyWitnessReceipt}={}){
if(trustPlane?.status!=="CANDIDATE_TRUST_SNAPSHOT_VERIFIED")return deny("TRUST_PLANE_NOT_VERIFIED");
if(!iso(now)||!journal||!Array.isArray(journal.entries)||!Number.isSafeInteger(journal.headSequence)||!ne(journal.headHash)||!ne(journal.policyVersion))return deny("REVOCATION_JOURNAL_INVALID");
if(journal.policyVersion!==trustPlane.policyVersion)return deny("POLICY_VERSION_MISMATCH");
if(typeof readMonotonicAnchor!=="function"||typeof recontactJournal!=="function"||typeof verifyWitnessReceipt!=="function")return deny("REVOCATION_PLANE_DEPENDENCY_MISSING");
let anchor,remote,witness;try{anchor=await readMonotonicAnchor({journalId:journal.journalId});remote=await recontactJournal({journalId:journal.journalId});witness=await verifyWitnessReceipt({receipt:journal.witnessReceipt,headSequence:journal.headSequence,headHash:journal.headHash,policyVersion:journal.policyVersion});}catch{return deny("REVOCATION_PLANE_DEPENDENCY_ERROR");}
if(!Number.isSafeInteger(anchor?.sequence)||anchor.sequence>journal.headSequence||(anchor.sequence===journal.headSequence&&anchor.headHash!==journal.headHash)||!Array.isArray(anchor.revokedGrantIds)||anchor.revokedGrantIds.some(id=>!ne(id)))return deny("REVOCATION_REPLAY_OR_ANCHOR_MISMATCH");
if(remote?.status!=="CURRENT"||remote.sequence!==journal.headSequence||remote.headHash!==journal.headHash||remote.policyVersion!==journal.policyVersion)return deny("REVOCATION_RECONTACT_MISMATCH");
if(witness?.valid!==true||witness?.independent!==true)return deny("INDEPENDENT_WITNESS_INVALID");
let seq=anchor.sequence,prev=anchor.headHash;const replayed=[],eventIds=new Set();
for(const e of journal.entries){if(!Number.isSafeInteger(e.sequence)||e.sequence!==seq+1||e.previousHash!==prev||!ne(e.eventId)||eventIds.has(e.eventId)||!ne(e.policyVersion)||e.policyVersion!==journal.policyVersion||!iso(e.timestamp)||Date.parse(e.timestamp)>Date.parse(now)||!["GRANT_ISSUED","GRANT_REVOKED","GRANT_REINSTATED"].includes(e.type)||!ne(e.grantId))return deny("JOURNAL_CHAIN_OR_EVENT_INVALID");eventIds.add(e.eventId);const body={...e};delete body.recordHash;if(e.recordHash!==digest(body))return deny("JOURNAL_RECORD_DIGEST_MISMATCH");seq=e.sequence;prev=e.recordHash;replayed.push(e);}
if(seq!==journal.headSequence||prev!==journal.headHash)return deny("JOURNAL_HEAD_NOT_REPRODUCED");
const revoked=new Set(anchor.revokedGrantIds);for(const e of replayed){if(e.type==="GRANT_REVOKED")revoked.add(e.grantId);if(e.type==="GRANT_REINSTATED")revoked.delete(e.grantId);}
return Object.freeze({status:"CANDIDATE_REVOCATION_STATE_VERIFIED",journalSequence:seq,journalHead:prev,policyVersion:journal.policyVersion,revokedGrantIds:Object.freeze([...revoked].sort()),revocation:"RECONTACTED_AND_WITNESSED",authority:"NOT_CREATED",admission:"NOT_CREATED",actuation:"NONE",effect:"NOT_ASSERTED"});
}