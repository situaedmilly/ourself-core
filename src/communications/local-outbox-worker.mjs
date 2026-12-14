import { createHash } from "node:crypto";

const digest = value => "sha256:" + createHash("sha256").update(value,"utf8").digest("hex");
async function transaction(pool,fn) {
  const client=await pool.connect();
  try { await client.query("BEGIN"); const value=await fn(client); await client.query("COMMIT"); return value; }
  catch(error) { try { await client.query("ROLLBACK"); } catch {} throw error; }
  finally { client.release(); }
}

/** Database-only LOCAL_NODE worker. It materializes messages into registered endpoint inboxes. */
export function createLocalOutboxWorker({pool,retryBaseMs=5000,claimLeaseMs=30000,maxAttempts=8}) {
  if(!pool||typeof pool.connect!=="function") throw new TypeError("PostgreSQL pool is required.");
  if(!Number.isInteger(retryBaseMs)||retryBaseMs<0) throw new TypeError("retryBaseMs must be non-negative.");
  if(!Number.isInteger(claimLeaseMs)||claimLeaseMs<1000) throw new TypeError("claimLeaseMs must be at least 1000ms.");
  if(!Number.isInteger(maxAttempts)||maxAttempts<1) throw new TypeError("maxAttempts must be positive.");

  async function claimNext() {
    return transaction(pool,async client=>{
      const result=await client.query(
        `WITH candidate AS (
           SELECT outbox_id FROM public.comms_outbox
            WHERE ((status IN ('PENDING','RETRY') AND available_at<=now())
               OR (status='CLAIMED' AND claim_expires_at<=now()))
            ORDER BY available_at,created_at,outbox_id
            FOR UPDATE SKIP LOCKED LIMIT 1
         )
         UPDATE public.comms_outbox o
            SET status='CLAIMED',claimed_at=now(),
                claim_expires_at=now()+($1::bigint * interval '1 millisecond'),
                attempt_count=o.attempt_count+1
           FROM candidate c
          WHERE o.outbox_id=c.outbox_id
         RETURNING o.outbox_id,o.intent_id,o.route_id,o.event_payload,o.attempt_count`,
        [claimLeaseMs]
      );
      return result.rows[0]??null;
    });
  }

  async function retryOrDead(claimed,reason) {
    return transaction(pool,async client=>{
      const dead=claimed.attempt_count>=maxAttempts;
      const delay=retryBaseMs*Math.pow(2,Math.max(0,claimed.attempt_count-1));
      await client.query(
        `UPDATE public.comms_outbox SET status=$2,
          available_at=now()+($3::bigint * interval '1 millisecond'),
          claimed_at=NULL,claim_expires_at=NULL
          WHERE outbox_id=$1 AND status='CLAIMED'`,
        [claimed.outbox_id,dead?"DEAD":"RETRY",dead?0:delay]
      );
      await client.query(
        `INSERT INTO public.comms_state_events(subject_type,subject_id,event_type,evidence_ref,evidence_digest,event_data)
         VALUES ('INTENT',$1,$2,$3,$4,$5::jsonb)`,
        [claimed.intent_id,dead?"LOCAL_OUTBOX_DEAD":"LOCAL_OUTBOX_RETRY","outbox:"+claimed.outbox_id,digest(reason),JSON.stringify({reason,attemptCount:claimed.attempt_count})]
      );
      return {status:dead?"DEAD":"RETRY",outboxId:claimed.outbox_id,reason,attemptCount:claimed.attempt_count};
    });
  }

  async function materialize(claimed) {
    return transaction(pool,async client=>{
      const routeResult=await client.query(
        `SELECT transport_class,adapter_id,availability,valid_until FROM public.comms_routes WHERE route_id=$1`,
        [claimed.route_id]
      );
      const route=routeResult.rows[0];
      if(!route||route.transport_class!=="LOCAL_NODE"||route.adapter_id!==null||route.availability!=="AVAILABLE"||(route.valid_until&&new Date(route.valid_until)<=new Date()))
        throw new Error("LOCAL_OUTBOX_ROUTE_NOT_ADMISSIBLE");
      const payload=claimed.event_payload;
      if(!payload||payload.deliveryMode!=="LOCAL_NODE"||!payload.messageId||!payload.recipientPrincipalId)
        throw new Error("LOCAL_OUTBOX_EVENT_INVALID");

      const endpoints=await client.query(
        `SELECT endpoint_id,principal_id FROM public.comms_endpoints
          WHERE principal_id=$1 AND status='AVAILABLE'
            AND capabilities @> ARRAY['TEXT']::text[]
            AND key_ref IS NOT NULL AND node_ref IS NOT NULL
            AND lease_expires_at IS NOT NULL AND lease_expires_at>now()
          ORDER BY endpoint_id`,
        [payload.recipientPrincipalId]
      );
      if(endpoints.rowCount===0) throw Object.assign(new Error("NO_ACTIVE_LOCAL_ENDPOINT"),{retryable:true});

      const attempts=await client.query(
        `SELECT attempt_id FROM public.comms_attempts WHERE intent_id=$1 AND route_id=$2 ORDER BY ordinal LIMIT 1`,
        [claimed.intent_id,claimed.route_id]
      );
      const attemptId=attempts.rows[0]?.attempt_id??null;
      const inboxItemIds=[];
      let createdInboxItems=0;
      for(const endpoint of endpoints.rows) {
        const inserted=await client.query(
          `INSERT INTO public.comms_endpoint_inbox(endpoint_id,message_id,recipient_principal_id,status)
           VALUES ($1,$2,$3,'AVAILABLE')
           ON CONFLICT (endpoint_id,message_id) DO NOTHING
           RETURNING inbox_item_id`,
          [endpoint.endpoint_id,payload.messageId,endpoint.principal_id]
        );
        if(inserted.rowCount===0) continue;
        const inboxItemId=inserted.rows[0].inbox_item_id;
        inboxItemIds.push(inboxItemId); createdInboxItems++;
        const evidence={inboxItemId,endpointId:endpoint.endpoint_id,messageId:payload.messageId,outboxId:claimed.outbox_id};
        await client.query(
          `INSERT INTO public.comms_state_events(subject_type,subject_id,event_type,evidence_ref,evidence_digest,event_data)
           VALUES ('INBOX_ITEM',$1,'INBOX_ITEM_AVAILABLE',$2,$3,$4::jsonb)`,
          [inboxItemId,"outbox:"+claimed.outbox_id,digest(JSON.stringify(evidence)),JSON.stringify(evidence)]
        );
        if(attemptId) await client.query(
          `INSERT INTO public.comms_receipts(attempt_id,observation_source,observation_type,observed_at,evidence_ref,evidence_digest,authenticity,issuer_ref,causation_id)
           VALUES ($1,'LOCAL_RUNTIME','QUEUED',now(),$2,$3,'UNVERIFIED','OURSELFD-LOCAL-INBOX',$4)`,
          [attemptId,"inbox:"+inboxItemId,digest(JSON.stringify(evidence)),payload.messageId]
        );
      }
      await client.query(
        `UPDATE public.comms_outbox SET status='PUBLISHED',claimed_at=NULL,claim_expires_at=NULL
          WHERE outbox_id=$1 AND status='CLAIMED'`,
        [claimed.outbox_id]
      );
      await client.query(
        `INSERT INTO public.comms_state_events(subject_type,subject_id,event_type,evidence_ref,evidence_digest,event_data)
         VALUES ('INTENT',$1,'LOCAL_OUTBOX_MATERIALIZED',$2,$3,$4::jsonb)`,
        [claimed.intent_id,"outbox:"+claimed.outbox_id,digest(JSON.stringify({inboxItemIds})),JSON.stringify({endpointCount:endpoints.rowCount,createdInboxItems,inboxItemIds})]
      );
      return {status:"PUBLISHED_TO_LOCAL_INBOX",outboxId:claimed.outbox_id,endpointCount:endpoints.rowCount,createdInboxItems,inboxItemIds,deviceDelivery:"NOT_ESTABLISHED",externalEffects:"NONE"};
    });
  }

  return {
    async dispatchOnce() {
      const claimed=await claimNext();
      if(!claimed) return null;
      try { return await materialize(claimed); }
      catch(error) {
        if(error?.retryable) return retryOrDead(claimed,error.message);
        await retryOrDead(claimed,error?.message??"LOCAL_OUTBOX_WORKER_ERROR");
        throw error;
      }
    }
  };
}
