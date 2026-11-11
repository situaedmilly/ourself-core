const VERIFIED_LEVELS = new Set(["VERIFIED", "ADMITTED"]);
const ALLOWED_COGNITIONS = new Set(["PERCEPTION", "INTERPRETATION", "INQUIRY", "TEMPORAL", "SYNTHESIS", "MANIFESTATION", "WITNESS", "GOVERNANCE", "TRANSMISSION"]);

function result(status, errors, unresolved) {
  return { status, errors, unresolved };
}

/**
 * Semantic gate layered after JSON Schema validation.
 * Resolver callbacks must consult trusted OURSELF identity, authority,
 * evidence-custody, witness, and dispute registries. Missing resolvers never
 * produce a verified/admitted result.
 */
export function validateCognitiveEndpoint(record, services = {}) {
  const errors = [];
  const unresolved = [];
  if (!record || typeof record !== "object") {
    return result("REJECTED", [{ code: "RECORD_NOT_OBJECT" }], []);
  }

  const endpointId = record.endpoint_id;
  if (!ALLOWED_COGNITIONS.has(record.primary_cognition)) {
    errors.push({ code: "PRIMARY_COGNITION_UNSUPPORTED", value: record.primary_cognition ?? null });
  }
  if (!Array.isArray(record.secondary_capabilities) || record.secondary_capabilities.some(value => !ALLOWED_COGNITIONS.has(value))) {
    errors.push({ code: "SECONDARY_COGNITION_UNSUPPORTED" });
  }
  const assertion = record.status_assertion ?? {};
  const claimLevel = assertion.claim_level ?? "DECLARED";
  const witnessId = assertion.witness_endpoint_id;

  if (record.identity_status === "IDENTITY_VERIFIED" && !VERIFIED_LEVELS.has(claimLevel)) {
    errors.push({ code: "VERIFIED_STATUS_REQUIRES_VERIFIED_ASSERTION" });
  }
  if (record.identity_status === "ADMITTED" && claimLevel !== "ADMITTED") {
    errors.push({ code: "ADMITTED_STATUS_REQUIRES_ADMITTED_ASSERTION" });
  }

  if (VERIFIED_LEVELS.has(claimLevel)) {
    if (!witnessId || witnessId === endpointId) {
      errors.push({ code: "WITNESS_NOT_INDEPENDENT", endpointId, witnessId: witnessId ?? null });
    }
    if (!assertion.witness_receipt_ref) {
      errors.push({ code: "WITNESS_RECEIPT_MISSING" });
    }
    if (witnessId && witnessId !== endpointId) {
      if (typeof services.verifyWitness !== "function") {
        unresolved.push("WITNESS_REGISTRY_UNAVAILABLE");
      } else {
        const witness = services.verifyWitness({
          witnessEndpointId: witnessId,
          subjectEndpointId: endpointId,
          receiptRef: assertion.witness_receipt_ref,
          evidenceRefs: assertion.evidence_refs ?? []
        });
        if (witness?.verified !== true || witness?.independent !== true || witness?.custodyVerified !== true) {
          errors.push({ code: "WITNESS_VERIFICATION_FAILED", detail: witness?.reason ?? "Witness independence or custody not established" });
        }
      }
    }
  }

  if (record.identity_status === "IDENTITY_VERIFIED" || record.identity_status === "ADMITTED") {
    if (!record.identity_verification_receipt) errors.push({ code: "IDENTITY_VERIFICATION_RECEIPT_MISSING" });
    if (typeof services.verifyReceipt !== "function") unresolved.push("RECEIPT_CUSTODY_UNAVAILABLE");
    else if (record.identity_verification_receipt) {
      const verified = services.verifyReceipt(record.identity_verification_receipt);
      if (verified?.verified !== true || verified?.immutable !== true) {
        errors.push({ code: "IDENTITY_VERIFICATION_RECEIPT_INVALID" });
      }
    }
  }

  if (record.identity_status === "ADMITTED") {
    const history = Array.isArray(record.transition_history) ? record.transition_history : [];
    if (!record.admission_receipt) errors.push({ code: "ADMISSION_RECEIPT_MISSING" });
    if (history.length < 2 || history.at(-1)?.to_status !== "ADMITTED") {
      errors.push({ code: "ADMISSION_HISTORY_INCOMPLETE" });
    }
    for (let i = 0; i < history.length; i++) {
      const event = history[i];
      if (event.authority === endpointId) {
        errors.push({ code: "SELF_AUTHORIZATION_FORBIDDEN", index: i });
      }
      if (i > 0 && event.from_status !== history[i - 1].to_status) {
        errors.push({ code: "TRANSITION_CHAIN_DISCONTINUITY", index: i });
      }
      if (i === 0 && event.from_status !== null) {
        errors.push({ code: "TRANSITION_CHAIN_MUST_HAVE_GENESIS", index: i });
      }
      if (typeof services.verifyAuthority === "function" && event.authority !== endpointId) {
        const transitionAuthority = services.verifyAuthority({
          authorityId: event.authority,
          subjectEndpointId: endpointId,
          jurisdictionId: record.jurisdiction_id,
          operation: "ENDPOINT_STATUS_TRANSITION",
          resultingState: event.to_status
        });
        if (transitionAuthority?.authorized !== true || transitionAuthority?.independent !== true) {
          errors.push({ code: "TRANSITION_AUTHORITY_INVALID", index: i });
        }
      }
    }
    const authorityId = history.at(-1)?.authority;
    if (!authorityId || authorityId === endpointId) {
      errors.push({ code: "ADMISSION_AUTHORITY_NOT_INDEPENDENT" });
    } else if (typeof services.verifyAuthority !== "function") {
      unresolved.push("AUTHORITY_REGISTRY_UNAVAILABLE");
    } else {
      const authority = services.verifyAuthority({
        authorityId,
        subjectEndpointId: endpointId,
        jurisdictionId: record.jurisdiction_id,
        operation: "ENDPOINT_ADMISSION"
      });
      if (authority?.authorized !== true || authority?.independent !== true) {
        errors.push({ code: "ADMISSION_AUTHORITY_INVALID" });
      }
    }
    if (typeof services.verifyReceipt !== "function") unresolved.push("RECEIPT_CUSTODY_UNAVAILABLE");
    else if (record.admission_receipt) {
      const verified = services.verifyReceipt(record.admission_receipt);
      if (verified?.verified !== true || verified?.immutable !== true) {
        errors.push({ code: "ADMISSION_RECEIPT_INVALID" });
      }
    }
    if (typeof services.verifyDispute !== "function") unresolved.push("DISPUTE_REGISTRY_UNAVAILABLE");
    else {
      const dispute = services.verifyDispute(assertion.adjudication_ref);
      if (!dispute || !["RESOLVED", "ACCEPTED_WITH_CONTEST"].includes(dispute.disposition)) {
        errors.push({ code: "DISPUTE_ADJUDICATION_NOT_ESTABLISHED" });
      }
      if (dispute?.disposition === "ACCEPTED_WITH_CONTEST") {
        errors.push({ code: "CONTESTED_EVIDENCE_NOT_ADMISSIBLE_AS_UNQUALIFIED_TRUTH" });
      }
    }
  }

  if (errors.length) return result("REJECTED", errors, unresolved);
  if (unresolved.length) return result("UNVERIFIED", [], [...new Set(unresolved)]);
  return result("ACCEPTED", [], []);
}
