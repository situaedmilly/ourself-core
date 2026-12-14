import pg from "pg";

const { Client } = pg;
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL_REQUIRED");
if (process.env.OURSELF_COMMS_TEST_DATABASE !== "1") {
  throw new Error("SAFETY_GATE: set OURSELF_COMMS_TEST_DATABASE=1 only for a disposable/local communications test database");
}

const client = new Client({ connectionString: databaseUrl });
const checks = [];
const assert = (condition, label) => {
  if (!condition) throw new Error("ASSERTION_FAILED:" + label);
  checks.push(label);
};
async function rejects(label, fn) {
  await client.query("SAVEPOINT expected_rejection");
  let rejected = false;
  try { await fn(); } catch { rejected = true; }
  await client.query("ROLLBACK TO SAVEPOINT expected_rejection");
  await client.query("RELEASE SAVEPOINT expected_rejection");
  assert(rejected, label);
}

try {
  await client.connect();
  await client.query("BEGIN");

  const expectedTables = [
    "comms_principals","comms_addresses","comms_endpoints","comms_conversations",
    "comms_conversation_members","comms_messages","comms_message_recipients",
    "comms_sessions","comms_adapters","comms_routes","comms_intents",
    "comms_intent_targets","comms_admissions","comms_attempts","comms_receipts",
    "comms_recontacts","comms_recontact_receipts","comms_outbox","comms_endpoint_inbox","comms_state_events"
  ];
  const tableResult = await client.query(
    "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_name=ANY($1::text[])",
    [expectedTables]
  );
  assert(tableResult.rows[0].n === expectedTables.length, "all 20 communications persistence tables exist");

  const rlsResult = await client.query(
    "SELECT count(*)::int AS n FROM pg_class WHERE relnamespace='public'::regnamespace AND relname=ANY($1::text[]) AND relrowsecurity",
    [expectedTables]
  );
  assert(rlsResult.rows[0].n === expectedTables.length, "RLS enabled on all communications persistence tables");

  const principals = await client.query(`
    INSERT INTO public.comms_principals(kind,status,authority_domain)
    VALUES ('PERSON','ACTIVE','OURSELF-TEST'),('PERSON','ACTIVE','OURSELF-TEST')
    RETURNING principal_id
  `);
  const sender = principals.rows[0].principal_id;
  const recipient = principals.rows[1].principal_id;

  const address = await client.query(`
    INSERT INTO public.comms_addresses(owner_principal_id,address_type,namespace,address_value,scope,status)
    VALUES ($1,'PRINCIPAL','OURSELF','ourself:test:recipient','PRIVATE','ACTIVE')
    RETURNING address_id
  `,[recipient]);
  const conversation = await client.query(`
    INSERT INTO public.comms_conversations(created_by_principal_id,membership_version,policy_ref,status)
    VALUES ($1,1,'policy:test','OPEN') RETURNING conversation_id
  `,[sender]);
  const conversationId = conversation.rows[0].conversation_id;

  await client.query(`
    INSERT INTO public.comms_conversation_members(conversation_id,principal_id,role,status,membership_version)
    VALUES ($1,$2,'OWNER','ACTIVE',1),($1,$3,'MEMBER','ACTIVE',1)
  `,[conversationId,sender,recipient]);

  const intent = await client.query(`
    INSERT INTO public.comms_intents(actor_principal_id,action,conversation_id,payload_ref,policy_context_ref,requested_effect,idempotency_key,status)
    VALUES ($1,'SEND_MESSAGE',$2,'payload:test','policy:test','LOCAL_ONLY','intent-test-1','DRAFTED')
    RETURNING intent_id
  `,[sender,conversationId]);
  const intentId = intent.rows[0].intent_id;
  await client.query("UPDATE public.comms_intents SET status='DECLARED' WHERE intent_id=$1",[intentId]);
  await client.query("UPDATE public.comms_intents SET status='VALIDATED' WHERE intent_id=$1",[intentId]);
  await client.query("UPDATE public.comms_intents SET status='ADMITTED' WHERE intent_id=$1",[intentId]);
  await rejects("invalid intent transition rejected",()=>client.query(
    "UPDATE public.comms_intents SET status='DRAFTED' WHERE intent_id=$1",[intentId]
  ));

  const admission = await client.query(`
    INSERT INTO public.comms_admissions(intent_id,decision,issuer_principal_id,authority_receipt_ref,scope,issued_at,expires_at,nonce,decision_digest,signature_ref,crop_proof_ref,crop_proof_digest,crop_proof_payload)
    VALUES ($1,'ALLOW',$2,'authority:test',ARRAY['SEND_MESSAGE'],now(),now()+interval '5 minutes','nonce-allow-test','sha256:decision-test','signature:test','CROP:0.1:sha256:crop-allow','sha256:crop-allow',jsonb_build_object('algorithm','CROP','version','0.1','result','ORDER_PROVEN','ordered_event_ids',ARRAY['event:allow'],'concurrent_pairs','[]'::jsonb,'event_count',1,'authority_and_evidence','INPUT_ASSERTIONS_ONLY'))
    RETURNING admission_id
  `,[intentId,sender]);
  const route = await client.query(`
    INSERT INTO public.comms_routes(destination_address_id,transport_class,capabilities,availability)
    VALUES ($1,'LOCAL_NODE',ARRAY['TEXT'],'AVAILABLE') RETURNING route_id
  `,[address.rows[0].address_id]);
  const attempt = await client.query(`
    INSERT INTO public.comms_attempts(intent_id,admission_id,route_id,ordinal,idempotency_key,status)
    VALUES ($1,$2,$3,1,'attempt-test-1','CREATED') RETURNING attempt_id
  `,[intentId,admission.rows[0].admission_id,route.rows[0].route_id]);
  await client.query("UPDATE public.comms_attempts SET status='ACTUATING' WHERE attempt_id=$1",[attempt.rows[0].attempt_id]);
  await rejects("invalid attempt state regression rejected",()=>client.query(
    "UPDATE public.comms_attempts SET status='CREATED' WHERE attempt_id=$1",[attempt.rows[0].attempt_id]
  ));
  await client.query("UPDATE public.comms_attempts SET status='PERSISTED_LOCALLY' WHERE attempt_id=$1",[attempt.rows[0].attempt_id]);

  const denied = await client.query(`
    INSERT INTO public.comms_admissions(intent_id,decision,issuer_principal_id,authority_receipt_ref,scope,issued_at,expires_at,nonce,decision_digest,signature_ref,crop_proof_ref,crop_proof_digest,crop_proof_payload)
    VALUES ($1,'DENY',$2,'authority:deny',ARRAY['SEND_MESSAGE'],now(),now()+interval '5 minutes','nonce-deny-test','sha256:deny-test','signature:deny','CROP:0.1:sha256:crop-deny','sha256:crop-deny',jsonb_build_object('algorithm','CROP','version','0.1','result','ORDER_PROVEN','ordered_event_ids',ARRAY['event:deny'],'concurrent_pairs','[]'::jsonb,'event_count',1,'authority_and_evidence','INPUT_ASSERTIONS_ONLY'))
    RETURNING admission_id
  `,[intentId,sender]);
  await rejects("denied admission cannot create an attempt",()=>client.query(`
    INSERT INTO public.comms_attempts(intent_id,admission_id,route_id,ordinal,idempotency_key,status)
    VALUES ($1,$2,$3,2,'attempt-test-denied','CREATED')
  `,[intentId,denied.rows[0].admission_id,route.rows[0].route_id]));

  const message = await client.query(`
    INSERT INTO public.comms_messages(conversation_id,sender_principal_id,payload,content_type,content_digest,byte_length,policy_ref,sequence,membership_version)
    VALUES ($1,$2,$3::jsonb,'text/plain','sha256:message-test',5,'policy:test',1,1)
    RETURNING message_id
  `,[conversationId,sender,JSON.stringify({content_ref:"payload:message-test"})]);
  await client.query("INSERT INTO public.comms_message_recipients(message_id,recipient_principal_id,recipient_address_id) VALUES ($1,$2,$3)",
    [message.rows[0].message_id,recipient,address.rows[0].address_id]);

  const outsider = await client.query("INSERT INTO public.comms_principals(kind,status,authority_domain) VALUES ('PERSON','ACTIVE','OURSELF-TEST') RETURNING principal_id");
  await rejects("non-member cannot send into conversation",()=>client.query(
    "INSERT INTO public.comms_messages(conversation_id,sender_principal_id,payload,content_type,content_digest,byte_length,policy_ref,sequence,membership_version) VALUES ($1,$2,'{\"inline_text\":\"unauthorized\"}'::jsonb,'text/plain','sha256:unauthorized',12,'policy:test',2,1)",
    [conversationId,outsider.rows[0].principal_id]
  ));
  await rejects("non-member cannot be a message recipient",()=>client.query(
    "INSERT INTO public.comms_message_recipients(message_id,recipient_principal_id) VALUES ($1,$2)",
    [message.rows[0].message_id,outsider.rows[0].principal_id]
  ));
  await rejects("recipient address must belong to recipient principal",()=>client.query(
    "INSERT INTO public.comms_message_recipients(message_id,recipient_principal_id,recipient_address_id) VALUES ($1,$2,$3)",
    [message.rows[0].message_id,sender,address.rows[0].address_id]
  ));

  await rejects("message envelope is append-only",()=>client.query(
    "UPDATE public.comms_messages SET content_type='text/html' WHERE message_id=$1",[message.rows[0].message_id]
  ));
  await rejects("message recipient set is append-only",()=>client.query(
    "DELETE FROM public.comms_message_recipients WHERE message_id=$1",[message.rows[0].message_id]
  ));
  await rejects("message payload requires exactly one content source",()=>client.query(`
    INSERT INTO public.comms_messages(conversation_id,sender_principal_id,payload,content_type,content_digest,byte_length,policy_ref,sequence,membership_version)
    VALUES ($1,$2,'{"content_ref":"a","inline_text":"b"}'::jsonb,'text/plain','sha256:bad',1,'policy:test',2,1)
  `,[conversationId,sender]));


  await rejects("message membership version must match current conversation",()=>client.query(
    "INSERT INTO public.comms_messages(conversation_id,sender_principal_id,payload,content_type,content_digest,byte_length,policy_ref,sequence,membership_version) VALUES ($1,$2,'{\"inline_text\":\"stale\"}'::jsonb,'text/plain','sha256:stale',5,'policy:test',2,2)",
    [conversationId,sender]
  ));
  await rejects("message sequence must be contiguous",()=>client.query(
    "INSERT INTO public.comms_messages(conversation_id,sender_principal_id,payload,content_type,content_digest,byte_length,policy_ref,sequence,membership_version) VALUES ($1,$2,'{\"inline_text\":\"gap\"}'::jsonb,'text/plain','sha256:gap',3,'policy:test',3,1)",
    [conversationId,sender]
  ));


  const endpoint = await client.query(`
    INSERT INTO public.comms_endpoints(principal_id,endpoint_kind,capabilities,key_ref,status,last_seen_at,lease_expires_at,node_ref)
    VALUES ($1,'CLIENT',ARRAY['TEXT'],'key:test','AVAILABLE',now(),now()+interval '5 minutes','node:test')
    RETURNING endpoint_id
  `,[recipient]);
  const inboxItem = await client.query(`
    INSERT INTO public.comms_endpoint_inbox(endpoint_id,message_id,recipient_principal_id,status)
    VALUES ($1,$2,$3,'AVAILABLE') RETURNING inbox_item_id
  `,[endpoint.rows[0].endpoint_id,message.rows[0].message_id,recipient]);
  await client.query("UPDATE public.comms_endpoint_inbox SET status='RETRIEVED',retrieved_at=now() WHERE inbox_item_id=$1",[inboxItem.rows[0].inbox_item_id]);
  await client.query("UPDATE public.comms_endpoint_inbox SET status='ACKNOWLEDGED',acknowledged_at=now() WHERE inbox_item_id=$1",[inboxItem.rows[0].inbox_item_id]);
  await rejects("acknowledged inbox item cannot regress to available",()=>client.query(
    "UPDATE public.comms_endpoint_inbox SET status='AVAILABLE' WHERE inbox_item_id=$1",
    [inboxItem.rows[0].inbox_item_id]
  ));
  await rejects("inbox identity fields are immutable",()=>client.query(
    "UPDATE public.comms_endpoint_inbox SET recipient_principal_id=$2 WHERE inbox_item_id=$1",
    [inboxItem.rows[0].inbox_item_id,sender]
  ));

  const receipt = await client.query(`
    INSERT INTO public.comms_receipts(attempt_id,observation_source,observation_type,observed_at,evidence_digest,authenticity)
    VALUES ($1,'LOCAL_RUNTIME','QUEUED',now(),'sha256:receipt-test','UNVERIFIED')
    RETURNING receipt_id
  `,[attempt.rows[0].attempt_id]);
  await rejects("receipt evidence is append-only",()=>client.query(
    "UPDATE public.comms_receipts SET authenticity='CRYPTOGRAPHICALLY_VERIFIED' WHERE receipt_id=$1",[receipt.rows[0].receipt_id]
  ));


  const nativeIntent = await client.query(
    "INSERT INTO public.comms_intents(actor_principal_id,action,conversation_id,payload_ref,policy_context_ref,requested_effect,idempotency_key,status) VALUES ($1,'SEND_MESSAGE',$2,'payload:native','policy:test','NATIVE_NETWORK','intent-native-mismatch','DRAFTED') RETURNING intent_id",
    [sender,conversationId]
  );
  await client.query("UPDATE public.comms_intents SET status='DECLARED' WHERE intent_id=$1",[nativeIntent.rows[0].intent_id]);
  await client.query("UPDATE public.comms_intents SET status='VALIDATED' WHERE intent_id=$1",[nativeIntent.rows[0].intent_id]);
  await client.query("UPDATE public.comms_intents SET status='ADMITTED' WHERE intent_id=$1",[nativeIntent.rows[0].intent_id]);
  const nativeAdmission = await client.query(
    "INSERT INTO public.comms_admissions(intent_id,decision,issuer_principal_id,authority_receipt_ref,scope,issued_at,expires_at,nonce,decision_digest,signature_ref,crop_proof_ref,crop_proof_digest,crop_proof_payload) VALUES ($1,'ALLOW',$2,'authority:native',ARRAY['NATIVE_NETWORK'],now(),now()+interval '5 minutes','nonce-native-test','sha256:native-test','signature:native','CROP:0.1:sha256:crop-native','sha256:crop-native',jsonb_build_object('algorithm','CROP','version','0.1','result','ORDER_PROVEN','ordered_event_ids',ARRAY['event:native'],'concurrent_pairs','[]'::jsonb,'event_count',1,'authority_and_evidence','INPUT_ASSERTIONS_ONLY')) RETURNING admission_id",
    [nativeIntent.rows[0].intent_id,sender]
  );
  await rejects("native-network intent cannot use local-node route",()=>client.query(
    "INSERT INTO public.comms_attempts(intent_id,admission_id,route_id,ordinal,idempotency_key,status) VALUES ($1,$2,$3,1,'attempt-native-mismatch','CREATED')",
    [nativeIntent.rows[0].intent_id,nativeAdmission.rows[0].admission_id,route.rows[0].route_id]
  ));

  const adapter = await client.query(`
    INSERT INTO public.comms_adapters(adapter_class,protocol,protocol_version,capabilities,lifecycle,external_effect_scope)
    VALUES ('PLATFORM_API','test-protocol','0.1',ARRAY['TEXT'],'ADMITTED','BOUNDED_PRODUCTION')
    RETURNING adapter_id
  `);
  const foreignRoute = await client.query(`
    INSERT INTO public.comms_routes(destination_address_id,transport_class,adapter_id,capabilities,availability)
    VALUES ($1,'FOREIGN_ADAPTER',$2,ARRAY['TEXT'],'AVAILABLE') RETURNING route_id
  `,[address.rows[0].address_id,adapter.rows[0].adapter_id]);
  const foreignIntent = await client.query(`
    INSERT INTO public.comms_intents(actor_principal_id,action,conversation_id,payload_ref,policy_context_ref,requested_effect,idempotency_key,status)
    VALUES ($1,'SEND_MESSAGE',$2,'payload:foreign','policy:test','FOREIGN_NETWORK','intent-foreign-test','DRAFTED')
    RETURNING intent_id
  `,[sender,conversationId]);
  await client.query("UPDATE public.comms_intents SET status='DECLARED' WHERE intent_id=$1",[foreignIntent.rows[0].intent_id]);
  await client.query("UPDATE public.comms_intents SET status='VALIDATED' WHERE intent_id=$1",[foreignIntent.rows[0].intent_id]);
  await client.query("UPDATE public.comms_intents SET status='ADMITTED' WHERE intent_id=$1",[foreignIntent.rows[0].intent_id]);
  const foreignAdmission = await client.query(`
    INSERT INTO public.comms_admissions(intent_id,decision,issuer_principal_id,authority_receipt_ref,scope,issued_at,expires_at,nonce,decision_digest,signature_ref,crop_proof_ref,crop_proof_digest,crop_proof_payload)
    VALUES ($1,'ALLOW',$2,'authority:foreign',ARRAY['FOREIGN_NETWORK'],now(),now()+interval '5 minutes','nonce-foreign-test','sha256:foreign-test','signature:foreign','CROP:0.1:sha256:crop-foreign','sha256:crop-foreign',jsonb_build_object('algorithm','CROP','version','0.1','result','ORDER_PROVEN','ordered_event_ids',ARRAY['event:foreign'],'concurrent_pairs','[]'::jsonb,'event_count',1,'authority_and_evidence','INPUT_ASSERTIONS_ONLY'))
    RETURNING admission_id
  `,[foreignIntent.rows[0].intent_id,sender]);
  await rejects("bounded production adapter blocked by current external-effect posture",()=>client.query(`
    INSERT INTO public.comms_attempts(intent_id,admission_id,route_id,adapter_id,ordinal,idempotency_key,status)
    VALUES ($1,$2,$3,$4,1,'attempt-foreign-test','CREATED')
  `,[foreignIntent.rows[0].intent_id,foreignAdmission.rows[0].admission_id,foreignRoute.rows[0].route_id,adapter.rows[0].adapter_id]));

  await client.query("ROLLBACK");
  console.log(JSON.stringify({
    schema:"OURSELF.COMMUNICATIONS.POSTGRES.CONFORMANCE.v0.1",
    result:"PASSED",
    mode:"TRANSACTIONAL_TESTS_ROLLED_BACK",
    checks,
    external_effects:"NOT_PERFORMED"
  },null,2));
} catch (error) {
  try { await client.query("ROLLBACK"); } catch {}
  console.error(error);
  process.exitCode=1;
} finally {
  await client.end();
}
