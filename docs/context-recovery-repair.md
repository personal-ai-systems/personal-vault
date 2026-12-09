# Context recovery repair

Status: local implementation; publication and other-provider acceptance are separate.

## Index lifecycle

The watcher runs each refresh in a child process. A refresh has a 180-second
deadline (`--refresh-timeout-ms` can configure it); the supervisor survives a
stalled child and the next pass uses the existing dead-PID lock recovery.
Individual content reads also have a 15-second deadline. Unknown/live lock
owners are never reclaimed. Expected symlinks are excluded explicitly without
following them or treating the exclusion as failed coverage.

An unchanged source catalogue is not rewritten. A separate, atomic
`freshness.json` receipt records the successful reconciliation time and index
revision. Retrieval exposes `checkedAt` and `indexFreshness` (15-minute default
age threshold), separately from source coverage and passage truncation. A fresh
catalogue does not imply semantic understanding or full extracted text.

Authored annotation changes are reconciled against individual source hashes at
lookup. A valid annotation on an unchanged source remains available even when
another annotation changes. Changed source bytes still invalidate their old
summary. No model is called by indexing or retrieval.

## Workflow startup

An owner may configure a binding with `checkpoint` and `bootstrapSources`
(at most eight safe Vault-relative paths). On SessionStart, including resume or
compaction, the optional Codex adapter reads those selected current sources
directly. The bounded packet reports actual excerpts/hashes and any missing or
budget-omitted sources. It does not depend on a search index. Other bindings
retain on-demand behavior. Natural disclosure remains unchanged.

This establishes source delivery, not proof that every model performs the work.
Acceptance requires a real fresh chat with an ordinary task request, verified
source reads, an actual bounded action and explicit remaining gates. A read-only
trial must not be represented as a submitted application or native CV edit.

## Runtime parity

MCP status/health exposes `buildSha`, computed at startup from the server adapter
and shared file/context library sources. Version alone is insufficient evidence
that a running service matches a working tree. Restart only the affected service
after tests, then check initialization instructions and actual tool responses.

## Verification

Run `npm test` and `npm run test:context`. The worker suite includes a real
suspended refresh child: its deadline must terminate that child, preserve the
supervisor, reclaim the dead-owner lock and complete the next pass. The fixtures
also cover unchanged catalogue bytes, fresh receipt renewal, safe symlink
exclusion, per-source annotation reconciliation and workflow startup without an
index or a read-memory reminder.

The Job Search consumer owns its source catalogue, current profile/variant
selectors and stage receipts. Its discovery collector records observations of
known feed URLs without recreating cards or changing application states. Feed
absence is not closure. External posting checks, document editing and final
submission remain distinct verified operations.

## Local acceptance observation

A fresh local Codex project chat received current workflow excerpts and then
read the original task/profile files without a read-memory reminder. It checked
one known employer posting and selected an existing CV variant against its
registered content hash. A second fresh chat received all three configured
startup sources and executed a due-feed discovery pass with observations of
known URLs. Neither trial authorizes application submission, proves another
provider's behavior, or establishes unattended future runs. Detailed private
receipts stay in the owner's Vault, outside this repository.

Existing remote credentials retain their prior grants. This repair does not
claim that legacy Google/service-token authorization is a completed per-client
permission system; deploying new restricted remote principals remains separate.
