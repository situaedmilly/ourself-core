# ourself-core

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

Requires Node.js 22 or newer:

```sh
npm test
npm run test:e2e
node ourselfd/bin/ourselfd.mjs start
node ourselfd/bin/ourselfd.mjs health
node ourselfd/bin/ourselfd.mjs stop
```

Runtime state defaults to the gitignored `ourselfd/state/service-v1/`.
`trust/issuers.json` must be provisioned there before actions can be accepted;
missing or invalid trust state fails closed. The service does not infer trust
from a request or generate an authority key. Private signing keys must remain
outside the repository and state directory. A cryptographically valid
signature proves possession of the corresponding private key, not the
issuer's institutional identity unless that key's provisioning is independently
governed. Tests use ephemeral test-only keys and isolated state roots.

Each `POST /v1/actions` crossing adds a hash-chained audit record containing the
validated request ID, service boot/PID, accepted TCP endpoint tuple, and a
request-time macOS `lsof` process-owner observation. A client PID is recorded
only when exactly one process owns the matching outbound socket tuple;
unsupported platforms, observer failures, missing matches, and ambiguous
matches remain explicitly unresolved. Request-supplied PID values are never
used. This observation identifies an OS process owning the socket at that
moment; it does not establish the process's architectural identity, authority,
or the actor behind a historical request.

On the observed host, a current-user LaunchAgent named
`com.ourself.core.ourselfd` is configured with `KeepAlive` and a separate,
gitignored state root. Its local start/action/health/restart/recontact/replay
proof is recorded under `ourselfd/state/launchd-resident-v1/`; this host-local
installation is not automatically provisioned on other machines and does not
establish production authority or OS-level process isolation.

No `selfwebhook/` ingress is implemented; webhook verification and proposal
handling are outside this service's verified scope.

This implementation is not production-ready. See
[`ourselfd/READINESS.md`](ourselfd/READINESS.md) for the evidence-bounded
readiness matrix. Production key custody/rotation, OS-level process isolation,
independent witness identity, and institutional SELFGRAPH admission remain
unimplemented or unverified.