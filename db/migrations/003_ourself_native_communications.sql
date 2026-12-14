-- OURSELF Native Communications Matter Model v0.1
-- Additive candidate migration. Does not alter legacy TextNow or REVERSELF tables.
-- PostgreSQL 17 compatible by design; NOT YET APPLIED OR RUNTIME-VERIFIED.
BEGIN;

CREATE TABLE IF NOT EXISTS public.comms_principals (
  principal_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('PERSON','ORGANIZATION','DEVICE','SERVICE','AGENT')),
  display_name TEXT,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','SUSPENDED','REVOKED','DELETED')),
  authority_domain TEXT NOT NULL,
  key_refs TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.comms_addresses (
  address_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_principal_id UUID NOT NULL REFERENCES public.comms_principals(principal_id),
  address_type TEXT NOT NULL CHECK (address_type IN ('PRINCIPAL','DEVICE','SERVICE','ROOM','ALIAS')),
  namespace TEXT NOT NULL CHECK (namespace IN ('OURSELF','EXTERNAL')),
  address_value TEXT NOT NULL CHECK (length(address_value) > 0),
  scope TEXT NOT NULL CHECK (scope IN ('PRIVATE','CONVERSATION','ORG','PUBLIC')),
  resolver_ref TEXT,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','SUSPENDED','REVOKED','EXPIRED')),
  valid_from TIMESTAMPTZ,
  valid_until TIMESTAMPTZ,
  external_provider TEXT,
  external_id TEXT,
  external_binding_type TEXT CHECK (external_binding_type IN ('PHONE_NUMBER','EMAIL','USERNAME','APP_ID','OTHER')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until > valid_from),
  CHECK (
    (namespace = 'OURSELF' AND external_provider IS NULL AND external_id IS NULL AND external_binding_type IS NULL)
    OR
    (namespace = 'EXTERNAL' AND external_provider IS NOT NULL AND external_id IS NOT NULL AND external_binding_type IS NOT NULL)
  ),
  UNIQUE (namespace, address_value)
);
CREATE INDEX IF NOT EXISTS comms_addresses_owner_status_idx ON public.comms_addresses(owner_principal_id,status);

CREATE TABLE IF NOT EXISTS public.comms_endpoints (
  endpoint_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  principal_id UUID NOT NULL REFERENCES public.comms_principals(principal_id),
  endpoint_kind TEXT NOT NULL CHECK (endpoint_kind IN ('CLIENT','DEVICE','SERVICE','NODE')),
  capabilities TEXT[] NOT NULL DEFAULT '{}',
  key_ref TEXT,
  status TEXT NOT NULL CHECK (status IN ('AVAILABLE','UNAVAILABLE','SUSPENDED','REVOKED')),
  last_seen_at TIMESTAMPTZ,
  lease_expires_at TIMESTAMPTZ,
  node_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS comms_endpoints_principal_status_idx ON public.comms_endpoints(principal_id,status);

CREATE TABLE IF NOT EXISTS public.comms_conversations (
  conversation_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by_principal_id UUID NOT NULL REFERENCES public.comms_principals(principal_id),
  membership_version BIGINT NOT NULL DEFAULT 1 CHECK (membership_version > 0),
  policy_ref TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('OPEN','ARCHIVED','LOCKED','DELETED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.comms_conversation_members (
  conversation_id UUID NOT NULL REFERENCES public.comms_conversations(conversation_id),
  principal_id UUID NOT NULL REFERENCES public.comms_principals(principal_id),
  role TEXT NOT NULL CHECK (role IN ('OWNER','MODERATOR','MEMBER')),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','LEFT','REMOVED','INVITED')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  left_at TIMESTAMPTZ,
  membership_version BIGINT NOT NULL CHECK (membership_version > 0),
  PRIMARY KEY (conversation_id,principal_id,membership_version),
  CHECK (left_at IS NULL OR left_at >= joined_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS comms_conversation_one_active_membership_idx
  ON public.comms_conversation_members(conversation_id,principal_id) WHERE status='ACTIVE';

CREATE TABLE IF NOT EXISTS public.comms_messages (
  message_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.comms_conversations(conversation_id),
  sender_principal_id UUID NOT NULL REFERENCES public.comms_principals(principal_id),
  payload JSONB NOT NULL CHECK (jsonb_typeof(payload)='object'),
  CHECK ((payload ? 'content_ref') <> (payload ? 'inline_text')),
  content_type TEXT NOT NULL,
  content_digest TEXT NOT NULL,
  byte_length BIGINT NOT NULL CHECK (byte_length >= 0),
  policy_ref TEXT NOT NULL,
  causation_id TEXT,
  correlation_id TEXT,
  sequence BIGINT NOT NULL CHECK (sequence > 0),
  membership_version BIGINT NOT NULL CHECK (membership_version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (conversation_id,sequence)
);
CREATE TABLE IF NOT EXISTS public.comms_message_recipients (
  message_id UUID NOT NULL REFERENCES public.comms_messages(message_id),
  recipient_principal_id UUID NOT NULL REFERENCES public.comms_principals(principal_id),
  recipient_address_id UUID REFERENCES public.comms_addresses(address_id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id,recipient_principal_id)
);
CREATE INDEX IF NOT EXISTS comms_messages_conversation_sequence_idx ON public.comms_messages(conversation_id,sequence DESC);

CREATE TABLE IF NOT EXISTS public.comms_sessions (
  session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID REFERENCES public.comms_conversations(conversation_id),
  initiator_principal_id UUID NOT NULL REFERENCES public.comms_principals(principal_id),
  participant_principal_ids UUID[] NOT NULL,
  media_types TEXT[] NOT NULL CHECK (media_types <@ ARRAY['AUDIO','VIDEO','SCREEN','DATA']::TEXT[]),
  signaling_ref TEXT,
  status TEXT NOT NULL CHECK (status IN ('PROPOSED','RINGING','ACCEPTED','ACTIVE','HELD','ENDED','FAILED','EXPIRED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  CHECK (expires_at > created_at),
  CHECK (ended_at IS NULL OR ended_at >= created_at)
);

CREATE TABLE IF NOT EXISTS public.comms_adapters (
  adapter_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  adapter_class TEXT NOT NULL CHECK (adapter_class IN ('NATIVE_NODE','SMS_SMPP','SIP','EMAIL','PLATFORM_API','OTHER')),
  protocol TEXT NOT NULL,
  protocol_version TEXT NOT NULL,
  capabilities TEXT[] NOT NULL DEFAULT '{}',
  lifecycle TEXT NOT NULL CHECK (lifecycle IN ('PROPOSED','TEST_ONLY','ADMITTED','SUSPENDED','REVOKED','RETIRED')),
  authority_ref TEXT,
  jurisdiction_codes TEXT[] NOT NULL DEFAULT '{}',
  secret_ref TEXT,
  external_effect_scope TEXT NOT NULL CHECK (external_effect_scope IN ('NONE','SANDBOX','BOUNDED_PRODUCTION')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.comms_routes (
  route_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_endpoint_id UUID REFERENCES public.comms_endpoints(endpoint_id),
  destination_address_id UUID NOT NULL REFERENCES public.comms_addresses(address_id),
  transport_class TEXT NOT NULL CHECK (transport_class IN ('LOCAL_NODE','NATIVE_IP','STORE_FORWARD','FOREIGN_ADAPTER')),
  adapter_id UUID REFERENCES public.comms_adapters(adapter_id),
  jurisdiction_codes TEXT[] NOT NULL DEFAULT '{}',
  capabilities TEXT[] NOT NULL DEFAULT '{}',
  trust_policy_ref TEXT,
  cost_policy_ref TEXT,
  availability TEXT NOT NULL CHECK (availability IN ('AVAILABLE','DEGRADED','UNAVAILABLE','UNKNOWN')),
  valid_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (transport_class='FOREIGN_ADAPTER' AND adapter_id IS NOT NULL)
    OR
    (transport_class IN ('LOCAL_NODE','NATIVE_IP','STORE_FORWARD') AND adapter_id IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS comms_routes_destination_availability_idx ON public.comms_routes(destination_address_id,availability);

CREATE TABLE IF NOT EXISTS public.comms_intents (
  intent_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_principal_id UUID NOT NULL REFERENCES public.comms_principals(principal_id),
  action TEXT NOT NULL CHECK (action IN ('SEND_MESSAGE','START_SESSION','SHARE_MEDIA','UPDATE_PRESENCE','RESOLVE_ADDRESS')),
  conversation_id UUID REFERENCES public.comms_conversations(conversation_id),
  payload_ref TEXT,
  policy_context_ref TEXT,
  requested_effect TEXT NOT NULL CHECK (requested_effect IN ('LOCAL_ONLY','NATIVE_NETWORK','FOREIGN_NETWORK')),
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('DRAFTED','DECLARED','VALIDATED','ADMITTED','REJECTED','EXPIRED','CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  UNIQUE (actor_principal_id,idempotency_key),
  CHECK (expires_at IS NULL OR expires_at > created_at),
  CHECK (action NOT IN ('SEND_MESSAGE','SHARE_MEDIA') OR (conversation_id IS NOT NULL AND payload_ref IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS public.comms_intent_targets (
  intent_id UUID NOT NULL REFERENCES public.comms_intents(intent_id),
  address_id UUID NOT NULL REFERENCES public.comms_addresses(address_id),
  PRIMARY KEY (intent_id,address_id)
);

CREATE TABLE IF NOT EXISTS public.comms_admissions (
  admission_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intent_id UUID NOT NULL REFERENCES public.comms_intents(intent_id),
  decision TEXT NOT NULL CHECK (decision IN ('ALLOW','DENY')),
  issuer_principal_id UUID NOT NULL REFERENCES public.comms_principals(principal_id),
  authority_receipt_ref TEXT NOT NULL,
  scope TEXT[] NOT NULL,
  recipient_principal_ids UUID[] NOT NULL DEFAULT '{}',
  issued_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  nonce TEXT NOT NULL,
  decision_digest TEXT NOT NULL,
  signature_ref TEXT NOT NULL,
  crop_proof_ref TEXT NOT NULL,
  crop_proof_digest TEXT NOT NULL,
  crop_proof_payload JSONB NOT NULL CHECK (jsonb_typeof(crop_proof_payload)='object'),
  revocation_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (expires_at > issued_at),
  UNIQUE (issuer_principal_id,nonce)
);

CREATE TABLE IF NOT EXISTS public.comms_attempts (
  attempt_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intent_id UUID NOT NULL REFERENCES public.comms_intents(intent_id),
  admission_id UUID NOT NULL REFERENCES public.comms_admissions(admission_id),
  route_id UUID NOT NULL REFERENCES public.comms_routes(route_id),
  adapter_id UUID REFERENCES public.comms_adapters(adapter_id),
  ordinal INTEGER NOT NULL CHECK (ordinal > 0),
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('CREATED','ACTUATING','PERSISTED_LOCALLY','ACCEPTED_BY_ADAPTER','SUBMITTED_TO_NETWORK','FAILED','UNKNOWN','CANCELLED')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  failure_code TEXT,
  failure_detail_ref TEXT,
  UNIQUE (intent_id,route_id,ordinal),
  UNIQUE (adapter_id,idempotency_key,ordinal),
  UNIQUE (intent_id,idempotency_key),
  CHECK (completed_at IS NULL OR completed_at >= started_at)
);

CREATE TABLE IF NOT EXISTS public.comms_receipts (
  receipt_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id UUID NOT NULL REFERENCES public.comms_attempts(attempt_id),
  observation_source TEXT NOT NULL CHECK (observation_source IN ('LOCAL_RUNTIME','ADAPTER','NETWORK','ENDPOINT','RECIPIENT','INDEPENDENT_WITNESS')),
  observation_type TEXT NOT NULL CHECK (observation_type IN ('QUEUED','ACCEPTED','SUBMITTED','DELIVERED','READ','ACKNOWLEDGED','FAILED','REJECTED','EXPIRED')),
  observed_at TIMESTAMPTZ NOT NULL,
  evidence_ref TEXT,
  evidence_digest TEXT,
  authenticity TEXT NOT NULL CHECK (authenticity IN ('UNVERIFIED','CRYPTOGRAPHICALLY_VERIFIED','INDEPENDENTLY_WITNESSED')),
  issuer_ref TEXT,
  causation_id TEXT,
  supersedes_receipt_id UUID REFERENCES public.comms_receipts(receipt_id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS comms_receipts_attempt_observed_idx ON public.comms_receipts(attempt_id,observed_at);

CREATE TABLE IF NOT EXISTS public.comms_recontacts (
  recontact_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type TEXT NOT NULL CHECK (subject_type IN ('INTENT','ATTEMPT','MESSAGE','SESSION')),
  subject_id UUID NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('MISSING_RECEIPT','CONFLICTING_RECEIPTS','TIMEOUT','RETRY','MANUAL_REVIEW')),
  status TEXT NOT NULL CHECK (status IN ('OPEN','RECONCILING','RESOLVED','UNRESOLVED','CLOSED')),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ,
  resolution_ref TEXT,
  witness_ref TEXT,
  CHECK (closed_at IS NULL OR closed_at >= opened_at)
);
CREATE TABLE IF NOT EXISTS public.comms_recontact_receipts (
  recontact_id UUID NOT NULL REFERENCES public.comms_recontacts(recontact_id),
  receipt_id UUID NOT NULL REFERENCES public.comms_receipts(receipt_id),
  PRIMARY KEY (recontact_id,receipt_id)
);

CREATE TABLE IF NOT EXISTS public.comms_outbox (
  outbox_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intent_id UUID NOT NULL REFERENCES public.comms_intents(intent_id),
  route_id UUID NOT NULL REFERENCES public.comms_routes(route_id),
  event_payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','CLAIMED','PUBLISHED','RETRY','DEAD')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_at TIMESTAMPTZ,
  claim_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (intent_id,route_id)
);
CREATE INDEX IF NOT EXISTS comms_outbox_dispatch_idx ON public.comms_outbox(status,available_at,created_at);

CREATE TABLE IF NOT EXISTS public.comms_endpoint_inbox (
  inbox_item_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint_id UUID NOT NULL REFERENCES public.comms_endpoints(endpoint_id),
  message_id UUID NOT NULL REFERENCES public.comms_messages(message_id),
  recipient_principal_id UUID NOT NULL REFERENCES public.comms_principals(principal_id),
  status TEXT NOT NULL CHECK (status IN ('AVAILABLE','RETRIEVED','ACKNOWLEDGED','EXPIRED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  retrieved_at TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ,
  UNIQUE (endpoint_id,message_id),
  CHECK (retrieved_at IS NULL OR retrieved_at >= created_at),
  CHECK (acknowledged_at IS NULL OR acknowledged_at >= created_at)
);
CREATE INDEX IF NOT EXISTS comms_endpoint_inbox_endpoint_status_idx
  ON public.comms_endpoint_inbox(endpoint_id,status,created_at);

CREATE TABLE IF NOT EXISTS public.comms_state_events (
  event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type TEXT NOT NULL CHECK (subject_type IN ('INTENT','ATTEMPT','SESSION','CONVERSATION','INBOX_ITEM')),
  subject_id UUID NOT NULL,
  event_type TEXT NOT NULL,
  parent_event_id UUID REFERENCES public.comms_state_events(event_id),
  evidence_ref TEXT,
  evidence_digest TEXT,
  event_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS comms_state_events_subject_idx ON public.comms_state_events(subject_type,subject_id,recorded_at,event_id);


CREATE OR REPLACE FUNCTION public.comms_validate_intent_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF NOT (
    (OLD.status='DRAFTED' AND NEW.status IN ('DECLARED','CANCELLED','EXPIRED')) OR
    (OLD.status='DECLARED' AND NEW.status IN ('VALIDATED','REJECTED','CANCELLED','EXPIRED')) OR
    (OLD.status='VALIDATED' AND NEW.status IN ('ADMITTED','REJECTED','CANCELLED','EXPIRED')) OR
    (OLD.status='ADMITTED' AND NEW.status IN ('CANCELLED','EXPIRED'))
  ) THEN
    RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_INVALID_INTENT_TRANSITION:%->%',OLD.status,NEW.status;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS comms_intent_transition_guard ON public.comms_intents;
CREATE TRIGGER comms_intent_transition_guard BEFORE UPDATE OF status ON public.comms_intents
FOR EACH ROW EXECUTE FUNCTION public.comms_validate_intent_transition();

CREATE OR REPLACE FUNCTION public.comms_validate_attempt_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  a RECORD;
  r RECORD;
  adapter RECORD;
  intent_row RECORD;
BEGIN
  SELECT status,requested_effect INTO intent_row
  FROM public.comms_intents WHERE intent_id=NEW.intent_id;
  IF NOT FOUND OR intent_row.status <> 'ADMITTED' THEN
    RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_INTENT_NOT_ADMITTED';
  END IF;

  SELECT intent_id,decision,expires_at INTO a
  FROM public.comms_admissions WHERE admission_id=NEW.admission_id;
  IF NOT FOUND OR a.intent_id <> NEW.intent_id OR a.decision <> 'ALLOW' OR a.expires_at <= now() THEN
    RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_ADMISSION_INVALID_OR_MISMATCHED';
  END IF;

  SELECT transport_class,adapter_id,valid_until INTO r
  FROM public.comms_routes WHERE route_id=NEW.route_id;
  IF NOT FOUND OR (r.valid_until IS NOT NULL AND r.valid_until <= now()) THEN
    RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_ROUTE_UNAVAILABLE_OR_EXPIRED';
  END IF;
  IF NEW.adapter_id IS DISTINCT FROM r.adapter_id THEN
    RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_ATTEMPT_ADAPTER_ROUTE_MISMATCH';
  END IF;
  IF (intent_row.requested_effect='LOCAL_ONLY' AND r.transport_class <> 'LOCAL_NODE') OR
     (intent_row.requested_effect='NATIVE_NETWORK' AND r.transport_class NOT IN ('NATIVE_IP','STORE_FORWARD')) OR
     (intent_row.requested_effect='FOREIGN_NETWORK' AND r.transport_class <> 'FOREIGN_ADAPTER') THEN
    RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_EFFECT_ROUTE_CLASS_MISMATCH';
  END IF;

  IF r.transport_class='FOREIGN_ADAPTER' THEN
    SELECT lifecycle,external_effect_scope INTO adapter
    FROM public.comms_adapters WHERE adapter_id=NEW.adapter_id;
    IF NOT FOUND OR adapter.lifecycle <> 'ADMITTED' OR adapter.external_effect_scope <> 'SANDBOX' THEN
      RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_FOREIGN_ADAPTER_NOT_ADMITTED_FOR_SANDBOX';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS comms_attempt_admission_guard ON public.comms_attempts;
CREATE TRIGGER comms_attempt_admission_guard BEFORE INSERT ON public.comms_attempts
FOR EACH ROW EXECUTE FUNCTION public.comms_validate_attempt_insert();

CREATE OR REPLACE FUNCTION public.comms_validate_attempt_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF NOT (
    (OLD.status='CREATED' AND NEW.status IN ('ACTUATING','CANCELLED')) OR
    (OLD.status='ACTUATING' AND NEW.status IN ('PERSISTED_LOCALLY','ACCEPTED_BY_ADAPTER','SUBMITTED_TO_NETWORK','FAILED','UNKNOWN','CANCELLED')) OR
    (OLD.status='ACCEPTED_BY_ADAPTER' AND NEW.status IN ('SUBMITTED_TO_NETWORK','FAILED','UNKNOWN')) OR
    (OLD.status='SUBMITTED_TO_NETWORK' AND NEW.status IN ('FAILED','UNKNOWN')) OR
    (OLD.status='UNKNOWN' AND NEW.status IN ('SUBMITTED_TO_NETWORK','FAILED','CANCELLED'))
  ) THEN
    RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_INVALID_ATTEMPT_TRANSITION:%->%',OLD.status,NEW.status;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS comms_attempt_transition_guard ON public.comms_attempts;
CREATE TRIGGER comms_attempt_transition_guard BEFORE UPDATE OF status ON public.comms_attempts
FOR EACH ROW EXECUTE FUNCTION public.comms_validate_attempt_transition();


CREATE OR REPLACE FUNCTION public.comms_validate_message_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  conversation_row RECORD;
  expected_sequence BIGINT;
BEGIN
  SELECT status,membership_version INTO conversation_row
  FROM public.comms_conversations
  WHERE conversation_id=NEW.conversation_id
  FOR UPDATE;
  IF NOT FOUND OR conversation_row.status <> 'OPEN' THEN
    RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_CONVERSATION_NOT_OPEN';
  END IF;
  IF NEW.membership_version <> conversation_row.membership_version THEN
    RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_MESSAGE_MEMBERSHIP_VERSION_MISMATCH';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.comms_conversation_members
    WHERE conversation_id=NEW.conversation_id
      AND principal_id=NEW.sender_principal_id
      AND status='ACTIVE'
      AND membership_version=conversation_row.membership_version
  ) THEN
    RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_SENDER_NOT_ACTIVE_MEMBER';
  END IF;
  SELECT COALESCE(MAX(sequence),0)+1 INTO expected_sequence
  FROM public.comms_messages WHERE conversation_id=NEW.conversation_id;
  IF NEW.sequence <> expected_sequence THEN
    RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_MESSAGE_SEQUENCE_MISMATCH:expected %, received %',expected_sequence,NEW.sequence;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS comms_message_membership_guard ON public.comms_messages;
CREATE TRIGGER comms_message_membership_guard BEFORE INSERT ON public.comms_messages
FOR EACH ROW EXECUTE FUNCTION public.comms_validate_message_insert();

CREATE OR REPLACE FUNCTION public.comms_validate_message_recipient_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  message_row RECORD;
  address_owner UUID;
BEGIN
  SELECT conversation_id,membership_version INTO message_row
  FROM public.comms_messages WHERE message_id=NEW.message_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_MESSAGE_NOT_FOUND';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.comms_conversation_members
    WHERE conversation_id=message_row.conversation_id
      AND principal_id=NEW.recipient_principal_id
      AND status='ACTIVE'
      AND membership_version=message_row.membership_version
  ) THEN
    RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_RECIPIENT_NOT_ACTIVE_MEMBER';
  END IF;
  IF NEW.recipient_address_id IS NOT NULL THEN
    SELECT owner_principal_id INTO address_owner
    FROM public.comms_addresses WHERE address_id=NEW.recipient_address_id;
    IF NOT FOUND OR address_owner <> NEW.recipient_principal_id THEN
      RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_RECIPIENT_ADDRESS_OWNER_MISMATCH';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS comms_message_recipient_membership_guard ON public.comms_message_recipients;
CREATE TRIGGER comms_message_recipient_membership_guard BEFORE INSERT ON public.comms_message_recipients
FOR EACH ROW EXECUTE FUNCTION public.comms_validate_message_recipient_insert();

CREATE OR REPLACE FUNCTION public.comms_validate_inbox_transition()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.endpoint_id IS DISTINCT FROM OLD.endpoint_id
     OR NEW.message_id IS DISTINCT FROM OLD.message_id
     OR NEW.recipient_principal_id IS DISTINCT FROM OLD.recipient_principal_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_INBOX_IDENTITY_IMMUTABLE';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
    (OLD.status='AVAILABLE' AND NEW.status IN ('RETRIEVED','ACKNOWLEDGED','EXPIRED')) OR
    (OLD.status='RETRIEVED' AND NEW.status IN ('ACKNOWLEDGED','EXPIRED'))
  ) THEN
    RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_INVALID_INBOX_TRANSITION:%->%',OLD.status,NEW.status;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS comms_endpoint_inbox_transition_guard ON public.comms_endpoint_inbox;
CREATE TRIGGER comms_endpoint_inbox_transition_guard BEFORE UPDATE ON public.comms_endpoint_inbox
FOR EACH ROW EXECUTE FUNCTION public.comms_validate_inbox_transition();

CREATE OR REPLACE FUNCTION public.comms_reject_immutable_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'OURSELF_COMMUNICATIONS_APPEND_ONLY:%', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS comms_messages_append_only ON public.comms_messages;
CREATE TRIGGER comms_messages_append_only BEFORE UPDATE OR DELETE ON public.comms_messages
FOR EACH ROW EXECUTE FUNCTION public.comms_reject_immutable_mutation();
DROP TRIGGER IF EXISTS comms_message_recipients_append_only ON public.comms_message_recipients;
CREATE TRIGGER comms_message_recipients_append_only BEFORE UPDATE OR DELETE ON public.comms_message_recipients
FOR EACH ROW EXECUTE FUNCTION public.comms_reject_immutable_mutation();
DROP TRIGGER IF EXISTS comms_receipts_append_only ON public.comms_receipts;
CREATE TRIGGER comms_receipts_append_only BEFORE UPDATE OR DELETE ON public.comms_receipts
FOR EACH ROW EXECUTE FUNCTION public.comms_reject_immutable_mutation();
DROP TRIGGER IF EXISTS comms_admissions_append_only ON public.comms_admissions;
CREATE TRIGGER comms_admissions_append_only BEFORE UPDATE OR DELETE ON public.comms_admissions
FOR EACH ROW EXECUTE FUNCTION public.comms_reject_immutable_mutation();
DROP TRIGGER IF EXISTS comms_state_events_append_only ON public.comms_state_events;
CREATE TRIGGER comms_state_events_append_only BEFORE UPDATE OR DELETE ON public.comms_state_events
FOR EACH ROW EXECUTE FUNCTION public.comms_reject_immutable_mutation();

-- No client policies are admitted here. RLS therefore remains deny-by-default
-- for non-owner roles until separately reviewed policies and role bindings exist.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'comms_principals','comms_addresses','comms_endpoints','comms_conversations',
    'comms_conversation_members','comms_messages','comms_message_recipients',
    'comms_sessions','comms_adapters','comms_routes','comms_intents',
    'comms_intent_targets','comms_admissions','comms_attempts','comms_receipts',
    'comms_recontacts','comms_recontact_receipts','comms_outbox','comms_endpoint_inbox','comms_state_events'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  END LOOP;
END $$;

COMMIT;
