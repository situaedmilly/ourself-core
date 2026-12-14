import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { Pool } from "pg";
import { createLocalMessagingServer, listenLocalMessagingServer } from "../src/communications/local-messaging-api.mjs";
import { createCommunicationsAdmissionAdapter } from "../src/communications/crop-admission-adapter.mjs";
import { createLocalOutboxWorker } from "../src/communications/local-outbox-worker.mjs";

const databaseUrl=process.env.DATABASE_URL;
if(process.env.OURSELF_COMMS_TEST_DATABASE!=="1"||!databaseUrl) throw new Error("SAFETY_GATE: use an explicitly designated disposable database.");
const parsed=new URL(databaseUrl),databaseName=parsed.pathname.replace(/^\//,"");
if(!["127.0.0.1","localhost","::1"].includes(parsed.hostname)||!databaseName.endsWith("_test"))
  throw new Error("SAFETY_GATE: local API tests require loopback PostgreSQL and a database name ending in _test.");
const pool=new Pool({connectionString:databaseUrl,max:5}),checks=[];
const check=(condition,label)=>{assert.ok(condition,label);checks.push(label);};
const send=async(base,path,{method="GET",principalId,body,key}={})=>{
  const headers={}; if(principalId) headers["x-test-principal"]=principalId;
  if(body!==undefined) headers["content-type"]="application/json";
  if(key) headers["idempotency-key"]=key;
  const response=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  return {response,data:await response.json()};
};
let server,serverWithoutVerifier,serverWithoutAuthenticator;
try {
  const seeded=await pool.query(
    `INSERT INTO public.comms_principals(kind,status,authority_domain)
     VALUES ('PERSON','ACTIVE','OURSELF-LOCAL-API-TEST'),
            ('PERSON','ACTIVE','OURSELF-LOCAL-API-TEST'),
            ('PERSON','ACTIVE','OURSELF-LOCAL-API-TEST'),
            ('PERSON','ACTIVE','OURSELF-LOCAL-API-TEST')
     RETURNING principal_id`
  );
  const [senderId,recipientId,offlineRecipientId,outsiderId]=seeded.rows.map(r=>r.principal_id);
  await pool.query(
    `INSERT INTO public.comms_addresses(owner_principal_id,address_type,namespace,address_value,scope,status)
     VALUES ($1,'PRINCIPAL','OURSELF',$2,'PRIVATE','ACTIVE'), ($3,'PRINCIPAL','OURSELF',$4,'PRIVATE','ACTIVE')`,
    [recipientId,"ourself:test:"+recipientId,offlineRecipientId,"ourself:test:"+offlineRecipientId]
  );
  const authenticateRequest=req=>({principalId:req.headers["x-test-principal"]??null});
  const authorizeConversation=async({participantPrincipalIds})=>participantPrincipalIds.every(id=>[senderId,recipientId,offlineRecipientId].includes(id));
  // TEST-ONLY authority and causal evidence fixtures; neither is an OURSELF trust root.
  const authorizeIntent=createCommunicationsAdmissionAdapter({
    authorityVerifier:{
      verify:async intent=>({
        verified:true,decision:"ALLOW",intentId:intent.intentId,issuerPrincipalId:senderId,
        authorityReceiptRef:"test-only:authority:"+intent.intentId,
        scope:["SEND_MESSAGE","LOCAL_ONLY"],recipientPrincipalIds:intent.recipientPrincipalIds,
        issuedAt:new Date(Date.now()-1000),expiresAt:new Date(Date.now()+60000),
        nonce:randomUUID(),decisionDigest:"sha256:test-only-decision",signatureRef:"test-only:signature-fixture",
        verification:{verified:true,signatureValid:true,issuerTrusted:true,revocationChecked:true,scopeMatched:true,nonceFresh:true}
      })
    },
    causalEventFactory:async({intent})=>{
      const first="principal:"+intent.intentId,second="membership:"+intent.intentId;
      const makeEvent=(eventId,parents=[])=>({
        event_id:eventId,reality_id:"OURSELF",instance_id:"local-api-test",parents,
        authority:{status:"ADMITTED",reference:"test-only:"+eventId},
        execution:{status:"OBSERVED",receipt_id:"test-only-receipt:"+eventId,pre_state_hash:"pre:"+eventId,post_state_hash:"post:"+eventId},
        evidence:{status:"VERIFIED",digest:"sha256:"+eventId}
      });
      return [makeEvent(first),makeEvent(second,[first])];
    }
  });

  const authorizeEndpointRegistration=async({principalId,keyRef,nodeRef})=>
    [senderId,recipientId,offlineRecipientId].includes(principalId) &&
    keyRef.startsWith("test-key:") && nodeRef.startsWith("test-node:");
  server=createLocalMessagingServer({pool,authenticateRequest,authorizeConversation,authorizeIntent,authorizeEndpointRegistration});
  assert.throws(()=>listenLocalMessagingServer(server,{host:"0.0.0.0",port:0}),/loopback/);
  check(true,"server refuses non-loopback bind addresses");
  const address=await listenLocalMessagingServer(server),base="http://127.0.0.1:"+address.port;

  const health=await send(base,"/health");
  check(health.response.status===200&&health.data.externalEffects==="DISABLED","health reports local-only external-effect posture");
  const unbound=await send(base,"/v1/conversations",{method:"POST",body:{participantPrincipalIds:[recipientId],policyRef:"policy:test"}});
  check(unbound.response.status===401&&unbound.data.error==="CALLER_UNBOUND","unbound caller is denied");

  const created=await send(base,"/v1/conversations",{
    method:"POST",principalId:senderId,body:{participantPrincipalIds:[recipientId,offlineRecipientId],policyRef:"policy:local-api-test"}
  });
  check(created.response.status===201&&created.data.status==="OPEN","authorized conversation is created");
  const conversationId=created.data.conversationId,idempotencyKey="api-test-"+randomUUID();
  const registered=await send(base,"/v1/endpoints",{
    method:"POST",principalId:recipientId,
    body:{endpointKind:"CLIENT",capabilities:["TEXT"],keyRef:"test-key:"+recipientId,nodeRef:"test-node:"+recipientId,leaseSeconds:300}
  });
  check(registered.response.status===201&&registered.data.status==="AVAILABLE","authorized recipient endpoint is registered with a bounded lease");
  const endpointId=registered.data.endpoint_id;

  const sent=await send(base,"/v1/conversations/"+conversationId+"/messages",{
    method:"POST",principalId:senderId,key:idempotencyKey,
    body:{recipientPrincipalIds:[recipientId],text:"OURSELF native local message"}
  });
  check(sent.response.status===201&&sent.data.status==="PERSISTED_LOCALLY","message persists through LOCAL_NODE path");
  check(sent.data.outboxPending===true&&sent.data.externalEffects==="NONE","message creates pending outbox without external effects");

  const replay=await send(base,"/v1/conversations/"+conversationId+"/messages",{
    method:"POST",principalId:senderId,key:idempotencyKey,
    body:{recipientPrincipalIds:[recipientId],text:"OURSELF native local message"}
  });
  check(replay.response.status===200&&replay.data.idempotentReplay===true&&replay.data.messageId===sent.data.messageId,"idempotent retry returns original message");

  const reused=await send(base,"/v1/conversations/"+conversationId+"/messages",{
    method:"POST",principalId:senderId,key:idempotencyKey,
    body:{recipientPrincipalIds:[recipientId],text:"different content"}
  });
  check(reused.response.status===409&&reused.data.error==="IDEMPOTENCY_KEY_REUSED","idempotency key cannot be reused for changed content");

  const visible=await send(base,"/v1/conversations/"+conversationId+"/messages",{principalId:recipientId});
  check(visible.response.status===200&&visible.data.messages.length===1,"active recipient can retrieve persisted message");
  check(visible.data.messages[0].payload.inline_text==="OURSELF native local message","retrieval returns canonical message payload");

  const outsiderRead=await send(base,"/v1/conversations/"+conversationId+"/messages",{principalId:outsiderId});
  check(outsiderRead.response.status===403,"non-member cannot read conversation messages");
  const outsiderSend=await send(base,"/v1/conversations/"+conversationId+"/messages",{
    method:"POST",principalId:outsiderId,key:"outsider-"+randomUUID(),
    body:{recipientPrincipalIds:[recipientId],text:"unauthorized"}
  });
  check(outsiderSend.response.status===403,"non-member cannot submit a message");

  const persisted=await pool.query(
    `SELECT a.status AS attempt_status,r.transport_class,r.adapter_id,o.status AS outbox_status,
            rc.observation_source,rc.observation_type,rc.authenticity,
            ad.crop_proof_payload,ad.crop_proof_ref,ad.crop_proof_digest
       FROM public.comms_outbox o
       JOIN public.comms_attempts a ON a.intent_id=o.intent_id
       JOIN public.comms_admissions ad ON ad.admission_id=a.admission_id
       JOIN public.comms_routes r ON r.route_id=o.route_id
       JOIN public.comms_receipts rc ON rc.attempt_id=a.attempt_id
      WHERE o.event_payload->>'messageId'=$1`,
    [sent.data.messageId]
  );
  check(persisted.rowCount===1,"one recipient produces one durable local route attempt");
  check(persisted.rows[0].attempt_status==="PERSISTED_LOCALLY","local attempt records PERSISTED_LOCALLY");
  check(persisted.rows[0].crop_proof_payload.algorithm==="CROP"&&persisted.rows[0].crop_proof_payload.event_count===2&&persisted.rows[0].crop_proof_ref.startsWith("CROP:0.1:"),"complete CROP proof payload and digest reference are persisted with admission");
  const canonical=value=>Array.isArray(value)?"["+value.map(canonical).join(",")+"]":value&&typeof value==="object"?"{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonical(value[k])).join(",")+"}":JSON.stringify(value);
  const storedCropDigest="sha256:"+createHash("sha256").update(canonical(persisted.rows[0].crop_proof_payload),"utf8").digest("hex");
  check(persisted.rows[0].crop_proof_digest===storedCropDigest,"persisted CROP payload reproduces its canonical digest after JSONB round-trip");
  check(persisted.rows[0].transport_class==="LOCAL_NODE"&&persisted.rows[0].adapter_id===null,"local message has no foreign adapter");
  check(persisted.rows[0].outbox_status==="PENDING","outbox remains pending without delivery worker");
  check(persisted.rows[0].observation_source==="LOCAL_RUNTIME"&&persisted.rows[0].observation_type==="QUEUED"&&persisted.rows[0].authenticity==="UNVERIFIED","queue receipt preserves limited evidence meaning");

  const worker=createLocalOutboxWorker({pool,retryBaseMs:0,maxAttempts:4});
  const dispatchResults=await Promise.all([worker.dispatchOnce(),worker.dispatchOnce()]);
  const dispatched=dispatchResults.find(Boolean);
  check(dispatchResults.filter(Boolean).length===1,"concurrent workers cannot double-claim the same outbox row");
  check(dispatched?.status==="PUBLISHED_TO_LOCAL_INBOX"&&dispatched.createdInboxItems===1,"database worker materializes outbox into a local endpoint inbox");
  check(dispatched.deviceDelivery==="NOT_ESTABLISHED"&&dispatched.externalEffects==="NONE","local inbox publication does not claim device or network delivery");

  const inbox=await send(base,"/v1/endpoints/"+endpointId+"/inbox",{principalId:recipientId});
  check(inbox.response.status===200&&inbox.data.items.length===1,"registered endpoint can retrieve its own inbox");
  check(inbox.data.items[0].payload.inline_text==="OURSELF native local message","endpoint inbox contains canonical message content");
  const acknowledged=await send(base,"/v1/endpoints/"+endpointId+"/inbox/"+inbox.data.items[0].inbox_item_id+"/ack",{
    method:"POST",principalId:recipientId
  });
  check(acknowledged.response.status===200&&acknowledged.data.status==="ACKNOWLEDGED","recipient endpoint can explicitly acknowledge an inbox item");
  check(acknowledged.data.evidence==="UNVERIFIED_ENDPOINT_ASSERTION","endpoint acknowledgement remains an unverified assertion");
  const inboxAfterAck=await send(base,"/v1/endpoints/"+endpointId+"/inbox",{principalId:recipientId});
  check(inboxAfterAck.response.status===200&&inboxAfterAck.data.items.length===0,"acknowledged item leaves the available inbox view");

  const offlineKey="offline-"+randomUUID();
  const offlineSent=await send(base,"/v1/conversations/"+conversationId+"/messages",{
    method:"POST",principalId:senderId,key:offlineKey,
    body:{recipientPrincipalIds:[offlineRecipientId],text:"store until the endpoint appears"}
  });
  check(offlineSent.response.status===201,"message to an offline principal is durably persisted");
  await pool.query(
    "UPDATE public.comms_outbox SET status='CLAIMED',claimed_at=now()-interval '2 minutes',claim_expires_at=now()-interval '1 second' WHERE event_payload->>'messageId'=$1",
    [offlineSent.data.messageId]
  );
  const offlineRetry=await worker.dispatchOnce();
  check(offlineRetry?.attemptCount===1,"expired worker claim is recovered through its lease");
  check(offlineRetry?.status==="RETRY"&&offlineRetry.reason==="NO_ACTIVE_LOCAL_ENDPOINT","missing endpoint leaves a retryable outbox item rather than losing the message");
  const offlineRegistered=await send(base,"/v1/endpoints",{
    method:"POST",principalId:offlineRecipientId,
    body:{endpointKind:"CLIENT",capabilities:["TEXT"],keyRef:"test-key:"+offlineRecipientId,nodeRef:"test-node:"+offlineRecipientId,leaseSeconds:300}
  });
  check(offlineRegistered.response.status===201,"offline recipient can register a local endpoint later");
  const recovered=await worker.dispatchOnce();
  check(recovered?.status==="PUBLISHED_TO_LOCAL_INBOX"&&recovered.createdInboxItems===1,"retry publishes after an eligible endpoint lease appears");
  const offlineInbox=await send(base,"/v1/endpoints/"+offlineRegistered.data.endpoint_id+"/inbox",{principalId:offlineRecipientId});
  check(offlineInbox.response.status===200&&offlineInbox.data.items.length===1,"offline recipient receives the stored message in its local inbox");

  serverWithoutVerifier=createLocalMessagingServer({pool,authenticateRequest,authorizeConversation});
  const noVerifierAddress=await listenLocalMessagingServer(serverWithoutVerifier);
  const noVerifier=await send("http://127.0.0.1:"+noVerifierAddress.port,"/v1/conversations/"+conversationId+"/messages",{
    method:"POST",principalId:senderId,key:"no-verifier-"+randomUUID(),
    body:{recipientPrincipalIds:[recipientId],text:"must not be admitted"}
  });
  check(noVerifier.response.status===503&&noVerifier.data.error==="AUTHORITY_VERIFIER_NOT_CONFIGURED","missing authority verifier fails closed");

  serverWithoutAuthenticator=createLocalMessagingServer({pool,authorizeConversation,authorizeIntent});
  const noAuthAddress=await listenLocalMessagingServer(serverWithoutAuthenticator);
  const noAuth=await send("http://127.0.0.1:"+noAuthAddress.port,"/v1/conversations/"+conversationId+"/messages",{method:"GET"});
  check(noAuth.response.status===503&&noAuth.data.error==="AUTHENTICATOR_NOT_CONFIGURED","missing principal authenticator fails closed");

  console.log(JSON.stringify({
    schema:"OURSELF.COMMUNICATIONS.LOCAL_API.CONFORMANCE.v0.1",
    result:"PASSED",checks,testAuthority:"EXPLICIT_TEST_FIXTURE_ONLY",
    externalEffects:"NONE",outboxDispatch:"LOCAL_INBOX_ONLY"
  },null,2));
} catch(error) {
  console.error(error); process.exitCode=1;
} finally {
  for(const instance of [server,serverWithoutVerifier,serverWithoutAuthenticator])
    if(instance?.listening) await new Promise(resolve=>instance.close(resolve));
  await pool.end();
}
