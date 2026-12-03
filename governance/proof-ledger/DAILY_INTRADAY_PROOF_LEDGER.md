# OURSELF Daily / Intraday Proof Ledger

**Stable ID:** `SELF-LEDGER-01JZX9Y4C8Q7M6N5P4R3T2V1W0`  
**Canonical Authority:** GitHub repository record  
**Repository:** `situaedmilly/ourself-core`  
**Branch:** `main`  
**Path:** `governance/proof-ledger/DAILY_INTRADAY_PROOF_LEDGER.md`  
**Mode:** Append-only evidence ledger

---

## Constitutional Evidence Rule

**Stable ID:** `SELF-LAW-01JZXA0EVIDENCE000000000001`

No command, mutation, repository state, test result, gate, seal, or execution claim may be classified as **Verified** unless supported by direct witness evidence such as terminal output, file contents, a repository diff, a commit hash, runtime logs, or another attributable primary artifact.

Evidence tiers are preserved as:

- **Verified**: directly witnessed by a primary artifact.
- **Probable**: strongly supported but not directly witnessed.
- **Unwitnessed**: asserted or possible without primary evidence.
- **Symbolic**: doctrinal, semantic, or governance language rather than operational proof.
- **Speculative**: hypothetical, inferred, or unsupported.

---

## Stable Identity Doctrine

**Stable ID:** `SELF-LAW-01JZXA0STABLEID00000000001`

Every durable OURSELF entity MUST possess one immutable stable identifier at first canonical creation.

This requirement applies to all durable:

- doctrines and constitutional laws;
- ledgers and ledger entries;
- distinctions;
- decisions and refused mutations;
- gates, seals, authorizations, and authority transitions;
- evidence artifacts and witness records;
- repositories, projects, protocols, schemas, entities, events, and interfaces;
- tasks, defects, repairs, releases, migrations, and rollback targets;
- generated artifacts intended for later reference or machine processing.

### Canonical identifier form

```text
SELF-<TYPE>-<26-CHARACTER TIME-SORTABLE TOKEN>
```

Examples:

```text
SELF-DIST-01JZXA1P7K4W3R9N6M2Q8V5C0B
SELF-LAW-01JZXA2F8T5Y4U3I2O1P9L6K7J
SELF-EVID-01JZXA36R8D4N2Q7M5P1V9C0X
```

### Identifier laws

1. **Immutable:** a stable ID MUST never be edited, recycled, reassigned, or derived from mutable display text.
2. **Globally unique:** the same stable ID MUST never identify two entities across the OURSELF network.
3. **Created once:** the ID is minted when the entity first becomes durable and canonical.
4. **Location-independent:** moving, renaming, reorganizing, or exporting an entity MUST NOT alter its stable ID.
5. **Sequence-independent:** human-readable numbers such as `D-1733` are aliases, not identity.
6. **Reference-preserving:** merges and supersessions preserve the original ID and declare explicit relationships such as `supersedes`, `superseded_by`, `derived_from`, or `merged_into`.
7. **Evidence-bound:** an ID proves identity continuity, not operational truth. Evidence tiers remain independently required.
8. **Machine-readable:** canonical records MUST expose the stable ID in a predictable field or heading.
9. **No silent legacy:** a durable entity discovered without a stable ID MUST be classified `IDENTITY_DEBT` until assigned one through a witnessed mutation.
10. **No historical fabrication:** assigning an ID retroactively does not prove that the ID existed before the assigning commit.

### Required canonical fields

Every newly created durable record MUST contain, where applicable:

```yaml
stable_id: SELF-<TYPE>-<TOKEN>
display_id: optional human-readable alias
entity_type: canonical type
created_at: ISO-8601 timestamp or witnessed date
created_by: attributable principal or system
repository: canonical repository
canonical_path: canonical location
status: current governed state
evidence_tier: Verified | Probable | Unwitnessed | Symbolic | Speculative
derived_from: []
supersedes: []
superseded_by: null
```

A field may be explicitly `null` only when inapplicable or not yet witnessed. It MUST NOT be silently omitted when the schema requires it.

---

# 2026-07-28 · Delta-618

**Stable ID:** `SELF-DELTA-01JZXA4GITHUBLEDGER000000001`  
**Display ID:** `Delta-618`

## Session Delta

The canonical GitHub proof ledger was created in `situaedmilly/ourself-core`.

This is the first GitHub-native ledger entry. Earlier conversation entries, including Delta-502 through Delta-617, remain conversation artifacts unless separately committed or reconstructed from primary evidence.

## Artifacts Created or Changed

### Verified

- This canonical ledger file was created at `governance/proof-ledger/DAILY_INTRADAY_PROOF_LEDGER.md`.
- The target repository is `situaedmilly/ourself-core`.
- The target branch is `main`.

### Probable

- None.

### Unwitnessed

- Any local repository copy of this file.
- Any synchronization from ChatGPT conversation history into local working trees.
- Any project-specific proof ledger not separately committed to GitHub.

### Symbolic

- Canonical authority.
- Evidence boundary.
- Gate.
- Seal.
- Continuity doctrine.

### Speculative

- Automatic simultaneous synchronization between future conversation entries and GitHub.

## Claude Code Commands Actually Run

### Verified

- None. No Claude Code terminal transcript was supplied for this entry.

### Probable

- None.

### Unwitnessed

- Any Claude Code command executed outside the supplied evidence boundary.

### Symbolic

- None.

### Speculative

- Any undocumented command execution.

## Command Proofs

### Verified

- No Claude Code command proof was introduced.
- GitHub file creation is evidenced by the repository commit generated by the GitHub write operation.

### Probable

- None.

### Unwitnessed

- Local shell output, local Git status, and local branch state.

### Symbolic

- None.

### Speculative

- Any successful or failed execution not represented by a primary witness.

## New Distinctions

### D-1733 · GitHub Canonicality

**Stable ID:** `SELF-DIST-01JZXA5GITHUBCANON00000001`

A conversation ledger records dialogue memory. A GitHub ledger records durable repository memory. GitHub is the canonical authority when the two diverge.

**Tier:** Verified as governance doctrine recorded in this file.

### D-1734 · Commit-Bound Evidence

**Stable ID:** `SELF-DIST-01JZXA6COMMITBOUND00000001`

A GitHub mutation becomes operationally verifiable only when a resulting commit SHA or equivalent GitHub witness exists.

**Tier:** Verified as evidence policy.

### D-1735 · Synchronization Is an Execution Property

**Stable ID:** `SELF-DIST-01JZXA7SYNCPROPERTY00000001`

Two ledgers are not simultaneous merely because they contain similar language. Synchronization requires an executed write and attributable proof for each destination.

**Tier:** Verified as evidence policy.

## Refused Mutations

Refused:

- Backfilling Delta-502 through Delta-617 as GitHub-verified operational history without their original primary witnesses.
- Claiming that local repositories were updated.
- Claiming that Claude Code executed commands.
- Promoting any Probable, Unwitnessed, Symbolic, or Speculative claim to Verified without direct evidence.

## Rollback Path

Rollback target: the parent commit immediately preceding the creation commit for this file.

Lawful rollback methods:

1. Revert the creation commit, preserving history.
2. Delete this file through a new commit only if canonical authority is intentionally transferred elsewhere.

History should not be rewritten merely to remove an evidence record.

## Next Executable Action

For every future session ledger update:

1. Read the current GitHub file and obtain its blob SHA.
2. Append only the new session delta.
3. Commit the update to GitHub.
4. Return the resulting commit SHA as the primary witness.
5. Treat any chat-only version as non-canonical until the GitHub commit succeeds.

---

# 2026-07-28 · Delta-619

**Stable ID:** `SELF-DELTA-01JZXA8STABLEIDLAW0000001`  
**Display ID:** `Delta-619`

## Session Delta

The canonical OURSELF proof-ledger doctrine was amended to require immutable stable IDs for every durable entity.

## Artifacts Created or Changed

### Verified

- `governance/proof-ledger/DAILY_INTRADAY_PROOF_LEDGER.md` was updated in GitHub.
- The ledger itself received stable ID `SELF-LEDGER-01JZX9Y4C8Q7M6N5P4R3T2V1W0`.
- The Constitutional Evidence Rule received a stable ID.
- Stable Identity Doctrine was created with stable ID `SELF-LAW-01JZXA0STABLEID00000000001`.
- Delta-618 and distinctions D-1733 through D-1735 received stable IDs while retaining their display aliases.

### Probable

- None.

### Unwitnessed

- Stable-ID compliance across repositories other than this canonical file.
- Stable-ID compliance in local working trees.
- Automated validation or generation of stable IDs.

### Symbolic

- Identity continuity.
- Canonical identity.
- Constitutional inheritance.

### Speculative

- Network-wide stable-ID adoption without additional repository mutations.

## Claude Code Commands Actually Run

### Verified

- None. No Claude Code terminal output was supplied for this mutation.

### Probable

- None.

### Unwitnessed

- Any local or Claude Code command associated with stable-ID generation or validation.

### Symbolic

- None.

### Speculative

- Any undocumented stable-ID migration command.

## Command Proofs

### Verified

- The GitHub update operation and resulting commit SHA are the direct witnesses for this doctrine mutation.

### Probable

- None.

### Unwitnessed

- Local Git state and local file parity.

### Symbolic

- None.

### Speculative

- Automatic enforcement in repositories that have not adopted a validator.

## New Distinctions

### D-1736 · Identity Is Not Location

**Stable ID:** `SELF-DIST-01JZXA9IDENTITYLOCATION001`

A canonical path locates an entity. A stable ID identifies it. Relocation changes address, not identity.

**Tier:** Verified as doctrine recorded by this commit.

### D-1737 · Sequence Is Not Identity

**Stable ID:** `SELF-DIST-01JZXAASEQUENCEIDENTITY001`

Sequential labels support human navigation but are mutable presentation aliases. Stable IDs preserve machine continuity across reordering, import, merge, and migration.

**Tier:** Verified as doctrine recorded by this commit.

### D-1738 · Identity Debt

**Stable ID:** `SELF-DIST-01JZXABIDENTITYDEBT00001`

Any durable OURSELF entity without an immutable stable ID carries `IDENTITY_DEBT`. The debt is repaired only by a witnessed canonical mutation, never by retrospective assumption.

**Tier:** Verified as doctrine recorded by this commit.

## Refused Mutations

**Stable ID:** `SELF-REFUSAL-01JZXACSTABLEID00000001`

Refused:

- Claiming network-wide stable-ID compliance from a single-file doctrine update.
- Claiming that prior entities possessed their newly assigned IDs before this commit.
- Replacing existing human-readable aliases with opaque IDs.
- Treating stable identity as evidence of execution or truth.
- Silently minting IDs for unseen or inaccessible artifacts.

## Rollback Path

**Stable ID:** `SELF-ROLLBACK-01JZXADSTABLEID0000001`

Rollback must preserve history by reverting the stable-ID doctrine commit. Direct history rewriting is prohibited. A superseding doctrine may narrow or replace this law only by retaining this law's stable ID and declaring an explicit `superseded_by` relationship.

## Next Executable Action

**Stable ID:** `SELF-ACTION-01JZXAESTABLEIDVALIDATOR01`

Create a repository-level stable-ID schema and validator that:

1. validates canonical ID syntax;
2. detects duplicate IDs;
3. detects durable records with missing IDs;
4. reports `IDENTITY_DEBT` without silently mutating records;
5. emits a machine-readable validation report;
6. requires separate human authorization before any bulk migration.

---

## Continuity Seal

**Stable ID:** `SELF-SEAL-01JZXAFCONTINUITY0000001`

**No declaration without execution. No execution without evidence. No evidence without memory. No durable memory without stable identity.**


---

# 2026-12-03 · Delta-620

**Stable ID:** `SELF-DELTA-01M8Y2DDV0K4N7Q2P5R8T1W6XZ`  
**Display ID:** `Delta-620`  
**Observed:** 2026-12-03 08:44–08:47 EST  
**Execution host:** `OURSELFMAC.local` · macOS · Apple Silicon arm64  
**Capture posture:** Read-only source observation; file-level boot-partition capture to separate Mac staging storage.

## Session Delta

The physical SELFPI microSD was re-observed on the Mac. The current external physical device was enumerated as `/dev/disk12`, 125.1 GB (125,069,950,976 bytes), USB, removable, 512-byte blocks. Its partition map showed:

- `/dev/disk12s1`: FAT32, volume `SELFPI`, 536.9 MB, mounted at `/Volumes/SELFPI`.
- `/dev/disk12s2`: Linux, 124.5 GB (124,524,691,456 bytes), not mounted by macOS.

This is a fresh device observation and supersedes the earlier status of current device presence being unwitnessed. The device is currently mounted read-write according to `diskutil info`; no hardware write blocker was established.

The Mac reported approximately 23 GiB free on its internal data volume. This is insufficient for a complete 125.1 GB whole-device image. The ext4 root partition was not acquired.

A separate file-level capture of the mounted FAT32 boot volume was created under:

`/Users/millysituated/OURSELF-ARTIFACTS/SELFPI-PRESERVATION/20261203/`

The archive deliberately excludes macOS metadata paths `.fseventsd`, `.Spotlight-V100`, and AppleDouble `._*` files. It is not a sector image and does not include the Linux root partition, partition table sectors, unallocated space, or filesystem slack.

## Artifacts Created or Changed

### Verified

- `SELFPI-BOOT-FILES-20261203.tar.gz`
  - Size: 57,411,351 bytes.
  - SHA-256: `7ca77cb89e0d946a39b6fc3d38790d535e33d40b38d5efc13df2f5adab128d6e`.
  - Tar listing test: PASS.
- `SELFPI-BOOT-FILES-20261203.sha256.manifest`
  - 429 source files represented.
  - SHA-256: `15e3efb95547a4618418e186232b6574ebfaeb80744de4ca9c7ab488665dcfa7`.
- `SELFPI-BOOT-FILES-20261203.tar.list`
  - Archive member listing generated.
- `SELFPI-BOOT-FILES-20261203.receipt.txt`
  - Capture scope, source identity, limitations, and hashes recorded.
- Independent Python tar-member reconciliation:
  - Manifest files: 429.
  - Archive files: 429.
  - Missing: 0.
  - Extra: 0.
  - Hash mismatches: 0.
  - Result: `CONTENT_RECONCILIATION PASS`.

All four artifacts reside in a separate local staging directory, not on the source microSD. The capture is a file-level boot-partition artifact only.

### Probable

- The prior historical sanitized boot archive and its reported hash remain historical evidence only. The newly captured archive has a different hash and size; equivalence is not assumed.
- The historical ext4 identity and service findings remain useful context but were not re-established in this pass.

### Unwitnessed

- Whole-device image acquisition.
- Root partition acquisition or current ext4 file inventory.
- Current full-media cryptographic hash.
- Hardware write-blocking.
- Canonical archive replication to independent storage.
- Current SELFPI runtime, boot state, network reachability, or tunnel activity.
- Any Claude Code command or Claude Code mutation.

## Claude Code Commands Actually Run

### Verified

- None. No Claude Code terminal transcript was executed or supplied in this pass.

### Unwitnessed

- Any Claude Code command associated with this acquisition.

## Mac Terminal Commands Actually Run and Proofs

### Verified

- `diskutil list external physical`: identified current external physical `/dev/disk12` and both partitions.
- `diskutil info /dev/disk12`: confirmed USB removable device, 125,069,950,976 bytes, 512-byte blocks.
- `diskutil info /dev/disk12s1`: confirmed mounted FAT32 volume `SELFPI` at `/Volumes/SELFPI`.
- `diskutil info /dev/disk12s2`: confirmed Linux partition, 124,524,691,456 bytes, not mounted.
- `df -h`: internal Mac volume had approximately 23 GiB available.
- `du -sh /Volumes/SELFPI`: approximately 68 MB used.
- `tar -czf`: created the separate boot file archive.
- `shasum -a 256`: generated archive and manifest SHA-256 values.
- `tar -tzf`: archive listing test passed.
- Python `tarfile` + SHA-256 reconciliation: all 429 archived files matched the source manifest; zero missing, extra, or mismatched files.
- `find`: no local `DAILY_INTRADAY_PROOF_LEDGER.md` candidate was found under the searched home-directory scope.

### Failed / Refused / Constrained

- A combined inspection command containing `mount` was rejected by Desktop Commander blocked-command policy. No successful `mount` command execution is claimed.
- `fsck_msdos -n /dev/rdisk12s1` was attempted; output: `Cant open (Permission denied)`. No filesystem verdict is admitted.
- `debugfs` was not installed or available on the Mac PATH. No ext4 inspection was performed in this pass.
- No `dd`, formatting, partition editing, mounting, unmounting, or source-write command was run.

## New Distinctions

### D-1739 · Physical Recontact Is Not Complete Acquisition

**Stable ID:** `SELF-DIST-01M8Y2DDV0A4N7Q2P5R8T1W6XZ`

Freshly identifying a removable device proves present physical visibility and partition metadata. It does not prove that every partition, block, or filesystem has been acquired.

**Tier:** Verified as a distinction established by the observed device and capture boundary.

### D-1740 · File-Level Capture Is Not Sector-Level Imaging

**Stable ID:** `SELF-DIST-01M8Y2DDV0B4N7Q2P5R8T1W6XZ`

A manifest-backed archive can prove the captured files match their source bytes. It does not preserve unallocated blocks, filesystem slack, partition-table sectors, or the complete physical bitstream.

**Tier:** Verified as a distinction established by the capture method and its validation.

## Refused / Withheld Mutations

- No source-media formatting, repartitioning, reimaging, or filesystem repair.
- No writes to `/Volumes/SELFPI` intentionally issued by this acquisition.
- No credential, SSH key, boot configuration, or tunnel changes.
- No attempt to bypass the blocked `dd`, `mount`, or privilege boundary.
- No overwrite of the historical archive or any prior preservation artifact.
- No claim of hardware write protection; the mounted source reports read-write capability.

The Mac automounted the FAT32 partition. macOS metadata directories were present and excluded from the capture. Their prior creation time and origin are not attributed to this session.

## Rollback Path

No source-media rollback is required or authorized.

If the staged archive is later found defective, preserve it as a failed receipt and create a separately named replacement capture. Do not overwrite the original or historical archive. Local staging artifacts may be quarantined or removed only as a separate, explicitly recorded destination-side cleanup; never use cleanup against the source device.

## Next Executable Action

1. Secure a destination with at least 150 GB free, preferably a separate external evidence drive or approved remote evidence store.
2. Establish hardware write protection or an equivalent validated acquisition boundary before whole-device imaging.
3. Re-identify the device immediately before acquisition; never rely solely on the historical `disk12` name.
4. Acquire the entire 125,069,950,976-byte device through an approved forensic imaging path that does not bypass the current execution-policy boundary.
5. Independently hash and verify the complete image, preserve the partition map, and reconcile the boot archive against the whole-device capture.
6. Obtain a supported read-only ext4 inspection tool and inspect `disk12s2` without mounting it read-write.
7. Replicate the validated artifacts and receipts to independent durable storage.
8. Append the resulting hashes, tool versions, exit statuses, and acquisition witness to this canonical ledger.

## Admission Decision

**Physical card recontact:** VERIFIED.  
**Current device and partition map:** VERIFIED.  
**FAT32 boot file-level capture:** VERIFIED.  
**429-file archive reconciliation:** VERIFIED.  
**Full 125.1 GB image:** UNWITNESSED / NOT ACQUIRED.  
**Linux root partition capture:** UNWITNESSED / NOT ACQUIRED.  
**Filesystem health check:** UNWITNESSED; attempted check was denied permission.  
**Claude Code execution:** UNWITNESSED.  
**Canonical ledger mutation:** VERIFIED · commit `c237ff0b39b69f53dda110e0d155050af9c9f770`.

No declaration without execution. No execution without evidence. No evidence without provenance.

---

# 2026-12-03 · Delta-621

**Stable ID:** `SELF-DELTA-01M8Y2DDV1K4N7Q2P5R8T1W6XA`  
**Display ID:** `Delta-621`  
**Operation:** `SELFPI-FULLMEDIA-ACQUISITION-002`  
**Observed:** 2026-12-03 · active execution session  
**Execution host:** `OURSELFMAC.local` · macOS · Apple Silicon arm64

## Session Delta

The founder directed full-media acquisition of the currently attached SELFPI microSD, using Dropbox, GitHub, TinyFish, and other available cloud realities. The acquisition procedure, existing preservation evidence, current source access, destination reachability, and alternative Pi-host route were investigated. Full-device acquisition did not begin because a direct read-only open of the source block device failed with permission denied, the media is not hardware write-protected, Desktop Commander explicitly blocks `dd` and `sudo`, the only local writable volume has insufficient free capacity, and the saved Pi SSH hostname did not resolve.

The attempt is **BLOCKED / NOT ACQUIRED**. No full-media image, root-partition capture, plaintext digest, encrypted raw object, or raw-upload manifest was created.

## Artifacts and Evidence

### Verified

- Current Mac device observation: `/dev/disk12`, USB removable, 125,069,950,976 bytes, 244,277,248 sectors at 512 bytes per sector.
- Current partition map: `disk12s1` FAT32 SELFPI (536,870,912 bytes); `disk12s2` Linux (124,524,691,456 bytes), not mounted by macOS.
- `diskutil info /dev/disk12` reports `Media Read-Only: No`.
- Device nodes `/dev/rdisk12` and `/dev/disk12` are owned by `root:operator`, mode `crw-r-----` and `brw-r-----`, respectively. Current user `millysituated` is not a member of `operator`.
- Direct Python `os.open('/dev/rdisk12', O_RDONLY)` returned `PermissionError: [Errno 13] Permission denied`.
- Desktop Commander configuration lists `dd`, `sudo`, `mount`, `umount`, and partition/format utilities among blocked commands. No policy change was made.
- Internal APFS Data volume showed approximately 24.5 GB free (reported by `df -k`), materially below the 125.1 GB image size.
- No separate external writable destination volume was present in `diskutil list external physical`.
- The historical Dropbox preflight file was retrieved from `/Activeadults4 Team Folder/OURSELF/SELFPI-PRESERVATION/20261201/SELFPI-RAW-ACQUISITION-PREFLIGHT-20261201.json`. It specifies the exact 125,069,950,976-byte source geometry, target Dropbox namespace, age-v1 recipient, Keychain identity labels, uploader path and SHA, source-hash/byte-count receipt requirements, and the explicit instruction not to bypass the `sudo`/`dd` block without founder approval.
- The age recipient record confirms the recipient is public encryption material and the matching private identity is intended to remain in the Mac login Keychain. The recorded round-trip test used synthetic data only; it does not prove that a card image was encrypted.
- The current Mac has `age v1.3.2`; the Keychain lookup for service `OURSELF-SELFPI-AGE`, account `selfpi-raw-20261201`, succeeded.
- The dedicated uploader virtual environment at `/Users/millysituated/OURSELF/integrations/dropbox/.venv` successfully imported `dropbox_cli` and `keyring`, refreshed Dropbox credentials, and authenticated as the connected account. This is an authentication witness only, not an image-upload witness.
- The original `dropbox_stream_upload.py` uploader was inspected. It requires an already-encrypted stdin stream, uses Dropbox upload sessions, checks remote size and Dropbox content hash, refuses existing local manifest overwrite, and can require a completed source SHA-256/byte-count/sector-geometry manifest before it commits an uploaded object.
- Dropbox namespace `14199590865` and the historical `20261201` preservation folder resolved through the existing local Dropbox API client.
- Exact target `SELFPI-RAW-125GB.img.age` and its proposed manifest were checked in the correct shared-folder namespace and returned `path/not_found`. Neither raw object currently exists at that location.
- Dropbox root listing and targeted searches located the historical preservation set. The historical sanitized boot archive is 57,462,164 bytes, SHA-256 `0fd1e30a42bedfcf2b6fb01ecc7b78a04147378871ff3ad55c91e8bc8fbd0a3e`; its manifest explicitly classifies it as a partial boot-partition copy, not a full disk image.
- The local uploader script was found under `/Users/millysituated/OURSELF/integrations/dropbox/dropbox_stream_upload.py`. Its matching Python virtual environment is available.
- SSH alias `ourself-selfpi` resolves to hostname `ourselfpimac.local`, user `selfadmin`, key path `~/.ssh/selfpi_claudeself_ed25519`, strict host-key checking enabled. Actual SSH connection failed DNS resolution: `Could not resolve hostname ourselfpimac.local`.
- GitHub repository `situaedmilly/ourself-core` is accessible with push/admin permission. Canonical ledger was re-read before this append; pre-append blob SHA: `75a7f21f610a6f291b2aebc2828e6b82b4a86387`.

### Probable

- The existing Dropbox resumable-stream uploader is suitable for a future encrypted raw-media object, subject to live revalidation of its source, key, path and code hash before use.
- The same Mac likely retains the intended Keychain encryption identity because the named lookup succeeded; the corresponding private key material has not been exported or inspected.
- The Pi may be physically or logically available through another current route, but the saved hostname cannot be resolved from this Mac at this observation time.

### Unwitnessed

- Full-device image creation or complete raw-sector read.
- Any bytes read from `/dev/rdisk12` during this operation.
- Current source SHA-256, encrypted image, remote Dropbox object, or upload manifest.
- Root filesystem acquisition or ext4 inspection.
- Independent external-storage replication.
- Current raw-media hardware write-blocking.
- Successful Pi/SELFPI network reachability from the Mac.
- Any Claude Code command or Claude Code mutation.

### Symbolic

- Full media as the complete physical source witness.
- Cloud realities as storage, custody, and verification destinations rather than substitutes for local source access.

### Speculative

- Any assertion that a cloud connector, TinyFish browser, GitHub, or Dropbox can directly read the local USB block device without a source-side process and authorized device access.

## Commands Actually Run

### Verified Mac/remote commands

- `diskutil list external physical`
- `diskutil info /dev/disk12`
- `df -h`, `df -k /System/Volumes/Data`
- `diskutil apfs list`
- `ls -lah /Volumes`
- `ls -lah ~/OURSELF-ARTIFACTS/SELFPI-PRESERVATION/20261203`
- `id`
- `command -v` checks for `dd`, `age`, `rsync`, `ssh`, and cloud clients
- `stat -f` against source device nodes
- Python import checks against the dedicated virtual environment
- Python direct read-only `os.open` against `/dev/rdisk12` (permission denied)
- `age --version`
- `security find-generic-password -s OURSELF-SELFPI-AGE -a selfpi-raw-20261201 -w` (secret output redirected; no secret exposed)
- `ssh -G ourself-selfpi`
- `ssh -o BatchMode=yes -o ConnectTimeout=8 ourself-selfpi ...` (DNS resolution failure)
- Read-only Python Dropbox API calls for account context and folder/object metadata
- `find` for the uploader and local virtual-environment modules
- Remote read of `dropbox_stream_upload.py` and `dropbox_cli.py`

### Blocked or failed

- A diagnostic command containing `mount` was rejected by Desktop Commander policy; no such command was executed.
- A raw-device read-only open failed with `PermissionError`.
- SSH to the saved Pi hostname failed with exit code 255 due to DNS resolution failure.
- An initial multi-probe tool batch returned an error because its one process contained a blocked `mount` invocation; independent probes were rerun separately.
- An initial Dropbox namespace metadata probe used an incorrect root header and returned HTTP 400; this was corrected by using the namespace-aware resolver. No remote object was created by either probe.
- No full-media imaging, `dd`, privileged read, source write, mount/unmount, or filesystem repair command ran successfully.

### Claude Code commands

- **Verified:** None. This operation used Desktop Commander terminal processes and connected cloud APIs; no Claude Code terminal transcript or invocation was observed.

## New Distinctions

### D-1741 · Cloud Reachability Is Not Source Reachability

**Stable ID:** `SELF-DIST-01M8Y2DDV2C4N7Q2P5R8T1W6XB`

Dropbox API authentication, namespace resolution, cloud storage availability, and GitHub write authority establish reachable destination surfaces. None grants local block-device read permission or proves a raw-media source stream exists.

**Tier:** Verified as a distinction from observed successful cloud auth/metadata and failed raw-device access.

### D-1742 · Encryption Readiness Is Not Encrypted Acquisition

**Stable ID:** `SELF-DIST-01M8Y2DDV2D4N7Q2P5R8T1W6XC`

An installed age binary, a resolvable recipient, and a Keychain identity lookup do not prove that source bytes were read, encrypted, or uploaded. Admission requires a complete source read receipt, plaintext digest, encryption completion, and remote integrity witness.

**Tier:** Verified as a distinction from the inspected pipeline contract and absent image/upload artifacts.

### D-1743 · Authorization Must Precede Boundary Change

**Stable ID:** `SELF-DIST-01M8Y2DDV2E4N7Q2P5R8T1W6XD`

A documented plan that proposes changing a command-policy boundary does not itself authorize that change. The historical preflight explicitly marks its temporary `sudo`/`dd` unblocking step as requiring explicit founder approval; this session did not change policy or attempt circumvention.

**Tier:** Verified as a documented governance distinction and observed unchanged policy.

## Refused / Withheld Mutations

- No change to Desktop Commander `blockedCommands`.
- No privilege escalation, operator-group change, chmod/chown, policy bypass, shell alias disguise, or alternate wrapper for blocked acquisition commands.
- No attempt to force unmount the source.
- No source-media formatting, repartitioning, filesystem repair, or write operation.
- No attempt to use GitHub, TinyFish, or Dropbox as an imaginary raw-device reader.
- No creation of an empty or synthetic raw-image object to impersonate acquisition.
- No overwrite of historical archives, receipts, or current Delta-620 artifacts.
- No Dropbox folder/file mutation occurred.

## Rollback Path

No source or cloud state was mutated by this attempt; there is no source rollback.

Preserve this failed acquisition attempt as an evidence record. If a later approved operation is performed, create a separately named acquisition package and new immutable receipt. Do not replace the historical December 1 archive or December 3 boot capture. Any future policy change must preserve the original blocked-command list and have an exact restoration receipt; this session made no such change.

## Next Executable Action

1. Keep the card attached; do not write, reformat, repair, or reimage it.
2. Provide a validated hardware write blocker or establish an approved, documented hardware read-only boundary.
3. Provide a separate evidence destination with at least 150 GB usable capacity, preferably 256 GB or larger, and verify its mount, free space, and identity.
4. Re-establish a reachable, authorized acquisition host. The current Pi alias is not DNS-resolvable; verify the Pi's current network identity and route rather than guessing an address.
5. Obtain the explicit authorization required by the recorded preflight before any change to the Desktop Commander policy boundary. Preserve every unrelated blocked command and prove exact restoration if this approved path is used.
6. Re-run device identification and block geometry checks. Confirm read-only device access before acquisition.
7. Stream the full 125,069,950,976 bytes into age encryption and the resumable Dropbox uploader using the inspected design, with pipeline exit-status capture and a source byte-count/SHA-256 receipt.
8. Independently verify the remote encrypted object's size and Dropbox content hash, then preserve a recoverable copy of the decryption identity.
9. Replicate the image and receipts to an independent durable destination; verify both copies.
10. Append the actual source hash, encrypted hash, cloud hash, byte count, exact tool versions, exit statuses, and remote object identifier only after primary witnesses exist.

## Admission Decision

**Current device recontact and geometry:** VERIFIED.  
**Source block-device read access:** BLOCKED / PERMISSION DENIED.  
**Write-protected acquisition boundary:** NOT ESTABLISHED.  
**Local full-image destination capacity:** INSUFFICIENT.  
**Dropbox authentication and target namespace:** VERIFIED.  
**Dropbox raw-image object:** NOT CREATED.  
**Age tool and named Keychain identity presence:** VERIFIED; use for this image UNWITNESSED.  
**Historical raw-acquisition design:** VERIFIED AS A FILE/PLAN; NOT EXECUTED.  
**Pi SSH route:** FAILED DNS RESOLUTION.  
**Full 125.1 GB image:** NOT ACQUIRED.  
**Linux root partition:** NOT ACQUIRED.  
**Claude Code commands:** NONE WITNESSED.  
**Canonical ledger mutation:** VERIFIED · append commit `99b74814ffe097afa8cd77e2349258f24cf0e79d`.

No declaration without execution. No execution without evidence. No evidence without provenance.

