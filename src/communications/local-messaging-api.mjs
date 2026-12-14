import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { isIP } from "node:net";

class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const json = (res,status,body) => {
  res.writeHead(status,{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"});
  res.end(JSON.stringify(body));
};
const digest = value => createHash("sha256").update(value,"utf8").digest("hex");
const stableStringify = value => {
  if(Array.isArray(value)) return "["+value.map(stableStringify).join(",")+"]";
  if(value&&typeof value==="object")
    return "{"+Object.keys(value).sort().map(key=>JSON.stringify(key)+":"+stableStringify(value[key])).join(",")+"}";
  return JSON.stringify(value);
};
const nonempty = (v,max=512) => typeof v==="string" && v.trim().length>0 && v.length<=max;

async function readJson(req,maxBytes) {
  const chunks=[]; let size=0;
  for await (const chunk of req) {
    size+=chunk.length;
    if(size>maxBytes) throw new ApiError(413,"BODY_TOO_LARGE","Request body exceeds the configured limit.");
    chunks.push(chunk);
  }
  if(!size) return {};
  try {
    const value=JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if(!value||typeof value!=="object"||Array.isArray(value)) throw new Error("not object");
    return value;
  } catch { throw new ApiError(400,"INVALID_JSON","Request body must be a valid JSON object."); }
}
async function tx(pool,fn) {
  const c=await pool.connect();
  try { await c.query("BEGIN"); const value=await fn(c); await c.query("COMMIT"); return value; }
  catch(e) { try { await c.query("ROLLBACK"); } catch {} throw e; }
  finally { c.release(); }
}
function uuid(v,field) {
  if(typeof v!=="string"||!UUID_RE.test(v)) throw new ApiError(422,"INVALID_FIELD",field+" must be a UUID.");
  return v;
}
function uuidList(v,field,{min=1,max=50}={}) {
  if(!Array.isArray(v)||v.length<min||v.length>max) throw new ApiError(422,"INVALID_FIELD",field+" must contain "+min+" to "+max+" UUIDs.");
  const a=v.map(x=>uuid(x,field));
  if(new Set(a).size!==a.length) throw new ApiError(422,"DUPLICATE_FIELD_VALUE",field+" must not contain duplicates.");
  return a;
}
async function activeMember(c,cid,pid,version) {
  const r=await c.query(
    `SELECT 1 FROM public.comms_conversation_members WHERE conversation_id=$1 AND principal_id=$2 AND status='ACTIVE' AND membership_version=$3`,
    [cid,pid,version]
  );
  if(r.rowCount!==1) throw new ApiError(403,"CONVERSATION_MEMBERSHIP_REQUIRED","Caller or recipient is not an active member at the current membership version.");
}
async function recipientAddresses(c,cid,ids,version) {
  const r=await c.query(
    `SELECT a.address_id,a.owner_principal_id FROM public.comms_addresses a
       JOIN public.comms_conversation_members m ON m.principal_id=a.owner_principal_id
        AND m.conversation_id=$1 AND m.status='ACTIVE' AND m.membership_version=$2
      WHERE a.owner_principal_id=ANY($3::uuid[]) AND a.namespace='OURSELF'
        AND a.address_type='PRINCIPAL' AND a.status='ACTIVE'
        AND (a.valid_from IS NULL OR a.valid_from<=now())
        AND (a.valid_until IS NULL OR a.valid_until>now())
      ORDER BY a.created_at,a.address_id`,
    [cid,version,ids]
  );
  const map=new Map();
  for(const row of r.rows) if(!map.has(row.owner_principal_id)) map.set(row.owner_principal_id,row.address_id);
  if(ids.some(id=>!map.has(id))) throw new ApiError(404,"OURSELF_ADDRESS_NOT_FOUND","One or more recipients do not have an active OURSELF principal address.");
  return ids.map(principalId=>({principalId,addressId:map.get(principalId)}));
}
function verifiedAdmission(a,intent) {
  const v=a?.verification,flags=["verified","signatureValid","issuerTrusted","revocationChecked","scopeMatched","nonceFresh"];
  if(!a||a.decision!=="ALLOW"||a.intentId!==intent.intentId||!v||flags.some(k=>v[k]!==true))
    throw new ApiError(403,"ADMISSION_NOT_VERIFIED","Trusted authority verifier did not return a complete verified ALLOW decision.");
  const cropProof=a.cropProof;
  const expectedCropDigest=cropProof ? "sha256:"+digest(stableStringify(cropProof)) : "";
  if (
    !cropProof ||
    cropProof.algorithm!=="CROP" ||
    cropProof.version!=="0.1" ||
    cropProof.result!=="ORDER_PROVEN" ||
    cropProof.authority_and_evidence!=="INPUT_ASSERTIONS_ONLY" ||
    !Array.isArray(cropProof.ordered_event_ids) ||
    !Array.isArray(cropProof.concurrent_pairs) ||
    !Number.isInteger(cropProof.event_count) ||
    cropProof.event_count<1 ||
    cropProof.event_count!==cropProof.ordered_event_ids.length ||
    a.cropProofDigest!==expectedCropDigest ||
    a.cropProofRef!=="CROP:0.1:"+expectedCropDigest
  ) {
    throw new ApiError(403,"CROP_PROOF_UNVERIFIED","A valid CROP causal-order proof and matching digest are required.");
  }
  const scope=Array.isArray(a.scope)?a.scope:[];
  if(!scope.includes("SEND_MESSAGE")||!scope.includes("LOCAL_ONLY"))
    throw new ApiError(403,"ADMISSION_SCOPE_MISMATCH","Admission does not cover the exact local messaging operation.");
  const expected=[...intent.recipientPrincipalIds].sort();
  const actual=Array.isArray(a.recipientPrincipalIds)?[...a.recipientPrincipalIds].sort():[];
  if(expected.length!==actual.length||expected.some((id,i)=>id!==actual[i]))
    throw new ApiError(403,"ADMISSION_RECIPIENT_MISMATCH","Admission recipients do not exactly match requested recipients.");
  for(const field of ["issuerPrincipalId","authorityReceiptRef","nonce","decisionDigest","signatureRef"])
    if(!nonempty(a[field])) throw new ApiError(403,"ADMISSION_EVIDENCE_INCOMPLETE","Verified admission is missing "+field+".");
  const issuedAt=new Date(a.issuedAt),expiresAt=new Date(a.expiresAt);
  if(Number.isNaN(issuedAt.getTime())||Number.isNaN(expiresAt.getTime())||expiresAt<=new Date()||expiresAt<=issuedAt)
    throw new ApiError(403,"ADMISSION_EXPIRED_OR_INVALID","Admission validity interval is invalid or expired.");
  return {...a,issuedAt,expiresAt};
}
async function createConversation(pool,{actorPrincipalId,participants,policyRef,authorizeConversation}) {
  const members=[...new Set([actorPrincipalId,...participants])];
  if(!nonempty(policyRef)) throw new ApiError(422,"INVALID_POLICY_REF","policyRef is required.");
  if(typeof authorizeConversation!=="function") throw new ApiError(503,"CONVERSATION_AUTHORIZER_NOT_CONFIGURED","Conversation membership authorization is not configured.");
  const decision=await authorizeConversation({creatorPrincipalId:actorPrincipalId,participantPrincipalIds:members,policyRef});
  if(decision!==true&&decision?.allowed!==true) throw new ApiError(403,"CONVERSATION_NOT_AUTHORIZED","Conversation membership was not authorized.");
  return tx(pool,async c=>{
    const r=await c.query(
      `INSERT INTO public.comms_conversations(created_by_principal_id,membership_version,policy_ref,status)
       VALUES ($1,1,$2,'OPEN') RETURNING conversation_id,membership_version,status,created_at`,
      [actorPrincipalId,policyRef]
    );
    const row=r.rows[0];
    for(const id of members) await c.query(
      `INSERT INTO public.comms_conversation_members(conversation_id,principal_id,role,status,membership_version)
       VALUES ($1,$2,$3,'ACTIVE',1)`,
      [row.conversation_id,id,id===actorPrincipalId?"OWNER":"MEMBER"]
    );
    return {conversationId:row.conversation_id,membershipVersion:row.membership_version,status:row.status,participantPrincipalIds:members,createdAt:row.created_at};
  });
}
async function getIntent(c,actor,key) {
  const r=await c.query(
    `SELECT intent_id,conversation_id,payload_ref,status FROM public.comms_intents
      WHERE actor_principal_id=$1 AND idempotency_key=$2 FOR UPDATE`,
    [actor,key]
  );
  return r.rows[0]??null;
}
async function getExistingMessage(c,intentId) {
  const r=await c.query(
    `SELECT event_payload->>'messageId' AS message_id,event_payload->>'sequence' AS sequence
       FROM public.comms_outbox WHERE intent_id=$1 ORDER BY created_at,outbox_id LIMIT 1`,
    [intentId]
  );
  return r.rows[0]??null;
}
async function rejectIntent(pool,intentId) {
  await pool.query(`UPDATE public.comms_intents SET status='REJECTED' WHERE intent_id=$1 AND status IN ('DECLARED','VALIDATED')`,[intentId]);
}
async function sendLocalMessage(pool,args) {
  const {actorPrincipalId,conversationId,recipientPrincipalIds,text,idempotencyKey,authorizeIntent}=args;
  if(typeof authorizeIntent!=="function") throw new ApiError(503,"AUTHORITY_VERIFIER_NOT_CONFIGURED","A trusted authority verifier is required before message admission.");
  if(!nonempty(text,16000)) throw new ApiError(422,"INVALID_MESSAGE","Message text must contain 1 to 16000 characters.");
  if(!nonempty(idempotencyKey,128)) throw new ApiError(422,"IDEMPOTENCY_KEY_REQUIRED","A 1 to 128 character Idempotency-Key is required.");
  const payloadDigest=digest(text),payloadRef="inline-sha256:"+payloadDigest;
  const prepared=await tx(pool,async c=>{
    const cr=await c.query(`SELECT conversation_id,membership_version,policy_ref,status FROM public.comms_conversations WHERE conversation_id=$1 FOR UPDATE`,[conversationId]);
    const conversation=cr.rows[0];
    if(!conversation) throw new ApiError(404,"CONVERSATION_NOT_FOUND","Conversation does not exist.");
    if(conversation.status!=="OPEN") throw new ApiError(409,"CONVERSATION_NOT_OPEN","Conversation is not open.");
    await activeMember(c,conversationId,actorPrincipalId,conversation.membership_version);
    for(const id of recipientPrincipalIds) await activeMember(c,conversationId,id,conversation.membership_version);
    const addresses=await recipientAddresses(c,conversationId,recipientPrincipalIds,conversation.membership_version);
    const old=await getIntent(c,actorPrincipalId,idempotencyKey);
    if(old) {
      if(old.conversation_id!==conversationId||old.payload_ref!==payloadRef) throw new ApiError(409,"IDEMPOTENCY_KEY_REUSED","Idempotency-Key was already used for a different message.");
      if(old.status==="ADMITTED") {
        const message=await getExistingMessage(c,old.intent_id);
        if(message) return {existingMessage:{messageId:message.message_id,sequence:Number(message.sequence),status:"PERSISTED_LOCALLY",idempotentReplay:true,outboxPending:true}};
        throw new ApiError(409,"IDEMPOTENCY_RESULT_UNAVAILABLE","Admitted intent has no committed local outbox message.");
      }
      if(old.status!=="VALIDATED") throw new ApiError(409,"IDEMPOTENCY_INTENT_NOT_RETRYABLE","Existing intent is not in a retryable validated state.");
      return {intentId:old.intent_id,membershipVersion:conversation.membership_version,policyRef:conversation.policy_ref,addresses};
    }
    const ir=await c.query(
      `INSERT INTO public.comms_intents(actor_principal_id,action,conversation_id,payload_ref,policy_context_ref,requested_effect,idempotency_key,status)
       VALUES ($1,'SEND_MESSAGE',$2,$3,$4,'LOCAL_ONLY',$5,'DRAFTED') RETURNING intent_id`,
      [actorPrincipalId,conversationId,payloadRef,conversation.policy_ref,idempotencyKey]
    );
    const intentId=ir.rows[0].intent_id;
    for(const address of addresses) await c.query(`INSERT INTO public.comms_intent_targets(intent_id,address_id) VALUES ($1,$2)`,[intentId,address.addressId]);
    await c.query(`UPDATE public.comms_intents SET status='DECLARED' WHERE intent_id=$1`,[intentId]);
    await c.query(`UPDATE public.comms_intents SET status='VALIDATED' WHERE intent_id=$1`,[intentId]);
    return {intentId,membershipVersion:conversation.membership_version,policyRef:conversation.policy_ref,addresses};
  });
  if(prepared.existingMessage) return prepared.existingMessage;
  const intent={intentId:prepared.intentId,actorPrincipalId,conversationId,recipientPrincipalIds,requestedEffect:"LOCAL_ONLY",action:"SEND_MESSAGE",payloadDigest,payloadRef,idempotencyKey,membershipVersion:prepared.membershipVersion,policyRef:prepared.policyRef};
  let admission;
  try { admission=verifiedAdmission(await authorizeIntent(intent),intent); }
  catch(error) { if((error instanceof ApiError||error?.status===403)&&error.status===403) await rejectIntent(pool,intent.intentId); throw error; }

  return tx(pool,async c=>{
    const cr=await c.query(`SELECT conversation_id,membership_version,policy_ref,status FROM public.comms_conversations WHERE conversation_id=$1 FOR UPDATE`,[conversationId]);
    const conversation=cr.rows[0];
    if(!conversation||conversation.status!=="OPEN"||conversation.membership_version!==prepared.membershipVersion) {
      await c.query(`UPDATE public.comms_intents SET status='REJECTED' WHERE intent_id=$1 AND status='VALIDATED'`,[intent.intentId]);
      throw new ApiError(409,"CONVERSATION_CHANGED","Conversation changed while admission was being evaluated.");
    }
    await activeMember(c,conversationId,actorPrincipalId,conversation.membership_version);
    for(const id of recipientPrincipalIds) await activeMember(c,conversationId,id,conversation.membership_version);
    const addresses=await recipientAddresses(c,conversationId,recipientPrincipalIds,conversation.membership_version);
    const ar=await c.query(
      `INSERT INTO public.comms_admissions(intent_id,decision,issuer_principal_id,authority_receipt_ref,scope,recipient_principal_ids,issued_at,expires_at,nonce,decision_digest,signature_ref,crop_proof_ref,crop_proof_digest,crop_proof_payload,revocation_ref)
       VALUES ($1,'ALLOW',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14) RETURNING admission_id`,
      [intent.intentId,admission.issuerPrincipalId,admission.authorityReceiptRef,admission.scope,recipientPrincipalIds,admission.issuedAt,admission.expiresAt,admission.nonce,admission.decisionDigest,admission.signatureRef,admission.cropProofRef,admission.cropProofDigest,JSON.stringify(admission.cropProof),admission.revocationRef??null]
    );
    const admissionId=ar.rows[0].admission_id;
    await c.query(`UPDATE public.comms_intents SET status='ADMITTED' WHERE intent_id=$1`,[intent.intentId]);
    const sr=await c.query(`SELECT COALESCE(MAX(sequence),0)+1 AS next_sequence FROM public.comms_messages WHERE conversation_id=$1`,[conversationId]);
    const sequence=Number(sr.rows[0].next_sequence);
    const mr=await c.query(
      `INSERT INTO public.comms_messages(conversation_id,sender_principal_id,payload,content_type,content_digest,byte_length,policy_ref,sequence,membership_version)
       VALUES ($1,$2,$3::jsonb,'text/plain',$4,$5,$6,$7,$8) RETURNING message_id,created_at`,
      [conversationId,actorPrincipalId,JSON.stringify({inline_text:text}),"sha256:"+payloadDigest,Buffer.byteLength(text,"utf8"),prepared.policyRef,sequence,conversation.membership_version]
    );
    const messageId=mr.rows[0].message_id;
    for(const address of addresses) await c.query(
      `INSERT INTO public.comms_message_recipients(message_id,recipient_principal_id,recipient_address_id) VALUES ($1,$2,$3)`,
      [messageId,address.principalId,address.addressId]
    );
    const outboxIds=[];
    for(const address of addresses) {
      const rr=await c.query(
        `SELECT route_id FROM public.comms_routes WHERE destination_address_id=$1 AND transport_class='LOCAL_NODE' AND availability='AVAILABLE' AND (valid_until IS NULL OR valid_until>now()) ORDER BY created_at,route_id LIMIT 1`,
        [address.addressId]
      );
      let routeId=rr.rows[0]?.route_id;
      if(!routeId) {
        const nr=await c.query(
          `INSERT INTO public.comms_routes(destination_address_id,transport_class,capabilities,availability) VALUES ($1,'LOCAL_NODE',ARRAY['TEXT'],'AVAILABLE') RETURNING route_id`,
          [address.addressId]
        );
        routeId=nr.rows[0].route_id;
      }
      const attemptKey=idempotencyKey+":"+address.addressId;
      const tr=await c.query(
        `INSERT INTO public.comms_attempts(intent_id,admission_id,route_id,ordinal,idempotency_key,status) VALUES ($1,$2,$3,1,$4,'CREATED') RETURNING attempt_id`,
        [intent.intentId,admissionId,routeId,attemptKey]
      );
      const attemptId=tr.rows[0].attempt_id;
      await c.query(`UPDATE public.comms_attempts SET status='ACTUATING' WHERE attempt_id=$1`,[attemptId]);
      await c.query(`UPDATE public.comms_attempts SET status='PERSISTED_LOCALLY' WHERE attempt_id=$1`,[attemptId]);
      const eventPayload={eventType:"OURSELF_MESSAGE_PERSISTED",messageId,conversationId,recipientPrincipalId:address.principalId,recipientAddressId:address.addressId,sequence,deliveryMode:"LOCAL_NODE"};
      const obr=await c.query(
        `INSERT INTO public.comms_outbox(intent_id,route_id,event_payload,status) VALUES ($1,$2,$3::jsonb,'PENDING') RETURNING outbox_id`,
        [intent.intentId,routeId,JSON.stringify(eventPayload)]
      );
      const outboxId=obr.rows[0].outbox_id; outboxIds.push(outboxId);
      await c.query(
        `INSERT INTO public.comms_receipts(attempt_id,observation_source,observation_type,observed_at,evidence_ref,evidence_digest,authenticity,issuer_ref,causation_id)
         VALUES ($1,'LOCAL_RUNTIME','QUEUED',now(),$2,$3,'UNVERIFIED','OURSELFD-LOCAL-MESSAGING',$4)`,
        [attemptId,"outbox:"+outboxId,"sha256:"+digest(JSON.stringify(eventPayload)),messageId]
      );
    }
    return {messageId,conversationId,sequence,status:"PERSISTED_LOCALLY",membershipVersion:conversation.membership_version,createdAt:mr.rows[0].created_at,outboxPending:true,outboxCount:outboxIds.length,externalEffects:"NONE"};
  });
}

async function registerEndpoint(pool,{actorPrincipalId,body,authorizeEndpointRegistration}) {
  if(typeof authorizeEndpointRegistration!=="function")
    throw new ApiError(503,"ENDPOINT_AUTHORIZER_NOT_CONFIGURED","Endpoint registration authorization is not configured.");
  const endpointKind=body.endpointKind??"CLIENT";
  if(!["CLIENT","DEVICE","SERVICE","NODE"].includes(endpointKind))
    throw new ApiError(422,"INVALID_ENDPOINT_KIND","endpointKind is not supported.");
  const capabilities=Array.isArray(body.capabilities)?[...new Set(body.capabilities)]:[];
  if(!capabilities.includes("TEXT")||capabilities.some(x=>!["TEXT","STRUCTURED_DATA","FILE","AUDIO","VIDEO","PRESENCE","STORE_FORWARD"].includes(x)))
    throw new ApiError(422,"INVALID_ENDPOINT_CAPABILITIES","Endpoint must declare TEXT and only supported capabilities.");
  if(!nonempty(body.keyRef)||!nonempty(body.nodeRef))
    throw new ApiError(422,"ENDPOINT_BINDING_REQUIRED","keyRef and nodeRef are required endpoint bindings.");
  const leaseSeconds=Number(body.leaseSeconds??300);
  if(!Number.isInteger(leaseSeconds)||leaseSeconds<30||leaseSeconds>86400)
    throw new ApiError(422,"INVALID_ENDPOINT_LEASE","leaseSeconds must be between 30 and 86400.");
  const decision=await authorizeEndpointRegistration({principalId:actorPrincipalId,endpointKind,capabilities,keyRef:body.keyRef,nodeRef:body.nodeRef,leaseSeconds});
  if(decision!==true&&decision?.allowed!==true)
    throw new ApiError(403,"ENDPOINT_REGISTRATION_NOT_AUTHORIZED","Endpoint registration was not authorized.");
  return tx(pool,async c=>{
    const result=await c.query(
      `INSERT INTO public.comms_endpoints(principal_id,endpoint_kind,capabilities,key_ref,status,last_seen_at,lease_expires_at,node_ref)
       VALUES ($1,$2,$3,$4,'AVAILABLE',now(),now()+($5::int * interval '1 second'),$6)
       RETURNING endpoint_id,principal_id,endpoint_kind,capabilities,status,lease_expires_at,node_ref`,
      [actorPrincipalId,endpointKind,capabilities,body.keyRef,leaseSeconds,body.nodeRef]
    );
    return result.rows[0];
  });
}

async function listEndpointInbox(pool,{actorPrincipalId,endpointId,limit=50}) {
  return tx(pool,async c=>{
    const endpoint=await c.query(
      `SELECT endpoint_id FROM public.comms_endpoints
        WHERE endpoint_id=$1 AND principal_id=$2 AND status='AVAILABLE' AND lease_expires_at>now()`,
      [endpointId,actorPrincipalId]
    );
    if(endpoint.rowCount!==1) throw new ApiError(403,"ENDPOINT_NOT_BOUND_TO_CALLER","Endpoint is not active and bound to the authenticated principal.");
    const items=await c.query(
      `SELECT i.inbox_item_id,i.status AS inbox_status,i.created_at,
              m.message_id,m.conversation_id,m.sequence,m.sender_principal_id,m.payload,
              m.content_type,m.content_digest,m.membership_version,m.created_at AS message_created_at
         FROM public.comms_endpoint_inbox i
         JOIN public.comms_messages m ON m.message_id=i.message_id
        WHERE i.endpoint_id=$1 AND i.status IN ('AVAILABLE','RETRIEVED')
        ORDER BY i.created_at,i.inbox_item_id LIMIT $2`,
      [endpointId,limit]
    );
    return items.rows;
  });
}

async function acknowledgeInboxItem(pool,{actorPrincipalId,endpointId,inboxItemId}) {
  return tx(pool,async c=>{
    const result=await c.query(
      `SELECT i.inbox_item_id,i.message_id,i.status,e.endpoint_id
         FROM public.comms_endpoint_inbox i
         JOIN public.comms_endpoints e ON e.endpoint_id=i.endpoint_id
        WHERE i.inbox_item_id=$1 AND i.endpoint_id=$2 AND e.principal_id=$3
          AND e.status='AVAILABLE' AND e.lease_expires_at>now()
        FOR UPDATE`,
      [inboxItemId,endpointId,actorPrincipalId]
    );
    const item=result.rows[0];
    if(!item) throw new ApiError(404,"INBOX_ITEM_NOT_FOUND","Inbox item is not available to this authenticated endpoint.");
    if(item.status==="ACKNOWLEDGED") return {inboxItemId,status:"ACKNOWLEDGED",idempotentReplay:true,evidence:"UNVERIFIED_ENDPOINT_ASSERTION"};
    if(!["AVAILABLE","RETRIEVED"].includes(item.status))
      throw new ApiError(409,"INBOX_ITEM_NOT_ACKNOWLEDGEABLE","Inbox item is not in an acknowledgeable state.");
    await c.query(
      `UPDATE public.comms_endpoint_inbox SET status='ACKNOWLEDGED',acknowledged_at=now() WHERE inbox_item_id=$1`,
      [inboxItemId]
    );
    const attempt=await c.query(
      `SELECT a.attempt_id FROM public.comms_outbox o
         JOIN public.comms_attempts a ON a.intent_id=o.intent_id AND a.route_id=o.route_id
        WHERE o.event_payload->>'messageId'=$1
          AND o.event_payload->>'recipientPrincipalId'=$2
        ORDER BY a.ordinal LIMIT 1`,
      [item.message_id,actorPrincipalId]
    );
    if(attempt.rows[0]) {
      const evidence={inboxItemId,endpointId,messageId:item.message_id,acknowledged:true};
      await c.query(
        `INSERT INTO public.comms_receipts(attempt_id,observation_source,observation_type,observed_at,evidence_ref,evidence_digest,authenticity,issuer_ref,causation_id)
         VALUES ($1,'ENDPOINT','ACKNOWLEDGED',now(),$2,$3,'UNVERIFIED',$4,$5)`,
        [attempt.rows[0].attempt_id,"inbox:"+inboxItemId,digest(JSON.stringify(evidence)),"endpoint:"+endpointId,item.message_id]
      );
    }
    await c.query(
      `INSERT INTO public.comms_state_events(subject_type,subject_id,event_type,evidence_ref,evidence_digest,event_data)
       VALUES ('INBOX_ITEM',$1,'INBOX_ITEM_ACKNOWLEDGED',$2,$3,$4::jsonb)`,
      [inboxItemId,"endpoint:"+endpointId,digest(item.message_id),JSON.stringify({messageId:item.message_id,endpointId,issuerPrincipalId:actorPrincipalId})]
    );
    return {inboxItemId,status:"ACKNOWLEDGED",idempotentReplay:false,evidence:"UNVERIFIED_ENDPOINT_ASSERTION"};
  });
}

async function listMessages(pool,{actorPrincipalId,conversationId,afterSequence=0,limit=50}) {
  return tx(pool,async c=>{
    const m=await c.query(
      `SELECT 1 FROM public.comms_conversation_members m JOIN public.comms_conversations c ON c.conversation_id=m.conversation_id AND c.membership_version=m.membership_version
       WHERE m.conversation_id=$1 AND m.principal_id=$2 AND m.status='ACTIVE'`,
      [conversationId,actorPrincipalId]
    );
    if(m.rowCount!==1) throw new ApiError(403,"CONVERSATION_MEMBERSHIP_REQUIRED","Only current active members may read conversation messages.");
    const r=await c.query(
      `SELECT m.message_id,m.sequence,m.sender_principal_id,m.payload,m.content_type,m.content_digest,m.byte_length,m.membership_version,m.created_at,
              COALESCE(json_agg(json_build_object('principalId',r.recipient_principal_id,'addressId',r.recipient_address_id)) FILTER (WHERE r.message_id IS NOT NULL),'[]'::json) AS recipients
         FROM public.comms_messages m LEFT JOIN public.comms_message_recipients r ON r.message_id=m.message_id
        WHERE m.conversation_id=$1 AND m.sequence>$2 GROUP BY m.message_id ORDER BY m.sequence LIMIT $3`,
      [conversationId,afterSequence,limit]
    );
    return r.rows;
  });
}

export function createLocalMessagingServer({pool,authenticateRequest,authorizeConversation,authorizeIntent,authorizeEndpointRegistration,maxBodyBytes=64*1024}) {
  if(!pool||typeof pool.connect!=="function") throw new TypeError("A PostgreSQL-compatible pool is required.");
  return createServer(async(req,res)=>{
    try {
      const url=new URL(req.url??"/","http://127.0.0.1");
      if(req.method==="GET"&&url.pathname==="/health") return json(res,200,{ok:true,service:"OURSELF-NATIVE-COMMUNICATIONS",persistence:"POSTGRESQL",externalEffects:"DISABLED"});
      if(typeof authenticateRequest!=="function") throw new ApiError(503,"AUTHENTICATOR_NOT_CONFIGURED","No OURSELF principal authenticator is configured.");
      const principal=await authenticateRequest(req),actorPrincipalId=principal?.principalId;
      if(!actorPrincipalId||!UUID_RE.test(actorPrincipalId)) throw new ApiError(401,"CALLER_UNBOUND","Request is not bound to an authenticated OURSELF principal.");

      if(req.method==="POST"&&url.pathname==="/v1/endpoints") {
        const body=await readJson(req,maxBodyBytes);
        return json(res,201,await registerEndpoint(pool,{actorPrincipalId,body,authorizeEndpointRegistration}));
      }
      const inboxMatch=url.pathname.match(/^\/v1\/endpoints\/([0-9a-f-]+)\/inbox$/i);
      if(inboxMatch&&req.method==="GET") {
        const endpointId=uuid(inboxMatch[1],"endpointId");
        const limit=Number(url.searchParams.get("limit")??50);
        if(!Number.isInteger(limit)||limit<1||limit>100) throw new ApiError(422,"INVALID_PAGINATION","Inbox limit must be between 1 and 100.");
        return json(res,200,{items:await listEndpointInbox(pool,{actorPrincipalId,endpointId,limit})});
      }
      const ackMatch=url.pathname.match(/^\/v1\/endpoints\/([0-9a-f-]+)\/inbox\/([0-9a-f-]+)\/ack$/i);
      if(ackMatch&&req.method==="POST") {
        const endpointId=uuid(ackMatch[1],"endpointId"),inboxItemId=uuid(ackMatch[2],"inboxItemId");
        return json(res,200,await acknowledgeInboxItem(pool,{actorPrincipalId,endpointId,inboxItemId}));
      }
      if(req.method==="POST"&&url.pathname==="/v1/conversations") {
        const body=await readJson(req,maxBodyBytes);
        const participants=uuidList(body.participantPrincipalIds??[],"participantPrincipalIds",{min:0,max:50});
        const result=await createConversation(pool,{actorPrincipalId,participants,policyRef:body.policyRef,authorizeConversation});
        return json(res,201,result);
      }
      const match=url.pathname.match(/^\/v1\/conversations\/([0-9a-f-]+)\/messages$/i);
      if(match&&req.method==="POST") {
        const conversationId=uuid(match[1],"conversationId"),body=await readJson(req,maxBodyBytes);
        const recipients=uuidList(body.recipientPrincipalIds,"recipientPrincipalIds");
        const key=req.headers["idempotency-key"]??body.idempotencyKey;
        const result=await sendLocalMessage(pool,{actorPrincipalId,conversationId,recipientPrincipalIds:recipients,text:body.text,idempotencyKey:key,authorizeIntent});
        return json(res,result.idempotentReplay?200:201,result);
      }
      if(match&&req.method==="GET") {
        const conversationId=uuid(match[1],"conversationId");
        const after=Number(url.searchParams.get("afterSequence")??0),limit=Number(url.searchParams.get("limit")??50);
        if(!Number.isSafeInteger(after)||after<0||!Number.isInteger(limit)||limit<1||limit>100) throw new ApiError(422,"INVALID_PAGINATION","afterSequence and limit are outside allowed ranges.");
        return json(res,200,{messages:await listMessages(pool,{actorPrincipalId,conversationId,afterSequence:after,limit})});
      }
      throw new ApiError(404,"ROUTE_NOT_FOUND","No matching local communications route exists.");
    } catch(error) {
      if(error instanceof ApiError) return json(res,error.status,{error:error.code,message:error.message});
      if(Number.isInteger(error?.status)&&error.status>=400&&error.status<500&&typeof error.code==="string")
        return json(res,error.status,{error:error.code,message:error.message??error.code});
      if(error?.code==="23503") return json(res,422,{error:"REFERENTIAL_INTEGRITY",message:"Referenced OURSELF matter object does not exist."});
      if(error?.code==="23505") return json(res,409,{error:"IDEMPOTENCY_OR_UNIQUENESS_CONFLICT",message:"Duplicate operation or matter identity was rejected."});
      return json(res,500,{error:"INTERNAL_ERROR",message:"The local communications operation failed."});
    }
  });
}
export function listenLocalMessagingServer(server,{host="127.0.0.1",port=0}={}) {
  if(isIP(host)===0||(host!=="127.0.0.1"&&host!=="::1")) throw new Error("OURSELF native local messaging may bind only to a loopback address.");
  return new Promise((resolve,reject)=>{
    const onError=e=>{server.off("listening",onListening);reject(e);};
    const onListening=()=>{server.off("error",onError);resolve(server.address());};
    server.once("error",onError);server.once("listening",onListening);server.listen(port,host);
  });
}
