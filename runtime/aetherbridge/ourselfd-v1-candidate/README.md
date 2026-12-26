# OURSELFD v1 bounded local witness candidate

This is a source-controlled candidate imported from the bounded local consumer-proof implementation. It has not been installed or activated as the canonical OURSELFD service.

## OURSELFD bounded local service

`ourselfd/` implements a loopback-only Node.js service for one capability:
`CREATE_LOCAL_WITNESS`. It accepts structured JSON requests, not shell text,
and binds to `127.0.0.1`. The service validates a signed Ed25519 authorization
envelope against a public-key trust store. The signature binds a digest of the
exact request identity and intent, plus the loaded policy/capability digest.
The service serializes requests, persists nonce/authorization replay records,
and invokes only the fixed `filesystem.create_witness` actuator.

The actuator and filesystem observer run as separate Node.js child processes
under the same host and OS user; this is process separation, not independent
identity or an OS security boundary. After observer agreement, the service
creates a bound receipt, submits the evidence to a local file graph adapter,
and recontacts the persisted witness/receipt/graph state. This adapter is not
connected to an institutional SELFGRAPH determiner.

Requires Node.js 22 or newer. The strict ingress parser imports the sibling `capability-registry-v0.1` package, so install and test in this order:

```sh
cd ../capability-registry-v0.1
npm ci
npm test
cd ../ourselfd-v1-candidate
npm test
npm run test:e2e
```

The `start`, `health`, and `stop` scripts are for isolated local evaluation only; do not install a LaunchAgent or expose a listener as part of this candidate review.

Runtime state defaults to the gitignored `ourselfd/state/service-v1/`.
`trust/issuers.json` must be provisioned there before actions can be accepted;
missing or invalid trust state fails closed. The service does not infer trust
from a request or generate an authority key. Private signing keys must remain
outside the repository and state directory. A cryptographically valid
signature proves possession of the corresponding private key, not the
issuer's institutional identity unless that key's provisioning is independently
governed. Tests use ephemeral test-only keys and isolated state roots.

HTTP ingress now parses request bytes with the strict JCS input gate from the
sibling verifier package before authorization. Duplicate JSON members, invalid
UTF-8, a UTF-8 BOM, malformed JSON, and oversize bodies are rejected before
authorization or effects. This is input hardening only: OURSELFD v1 request
digests and Ed25519 authorization signatures retain their existing canonical
JSON contract; they have not been migrated to JCS or domain-separated signing.

Each `POST /v1/actions` crossing adds a hash-chained audit record containing the
validated request ID, service boot/PID, accepted TCP endpoint tuple, and a
request-time macOS `lsof` process-owner observation. A client PID is recorded
only when exactly one process owns the matching outbound socket tuple;
unsupported platforms, observer failures, missing matches, and ambiguous
matches remain explicitly unresolved. Request-supplied PID values are never
used. This observation identifies an OS process owning the socket at that
moment; it does not establish the process's architectural identity, authority,
or the actor behind a historical request.

The host also has a separate host-local consumer-proof copy running under a
current-user LaunchAgent on loopback port `49605`. That process resides outside
this source-controlled candidate; it was not modified or restarted by this
work. This candidate package has not been installed as a LaunchAgent or
activated as a production service.

No `selfwebhook/` ingress is implemented; webhook verification and proposal
handling are outside this service's verified scope.

This implementation is not production-ready. See
[`ourselfd/READINESS.md`](ourselfd/READINESS.md) for the evidence-bounded
readiness matrix. Production key custody/rotation, OS-level process isolation,
independent witness identity, and institutional SELFGRAPH admission remain
unimplemented or unverified.